// node build.mjs && node --test djen.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { nextUntil, normalizeOab, validateItem, watchList, windowStart } from './.build/runtime/src/djen.mjs';

const source = (await Promise.all(['djen-prazo.js', 'importar.js', 'rotina.js', 'vigilancia.js', 'djen-view.js'].map(f => fs.readFile(new URL(`./${f}`, import.meta.url), 'utf8')))).join('\n');
function browser(api = async () => ({})) {
  const context = vm.createContext({ URLSearchParams, AbortSignal, setTimeout, api, date: v => v.split('-').reverse().join('/'), fetch: () => { throw new Error('rede real'); } });
  vm.runInContext(`${source}\nglobalThis.out = { djenCollect, djenSync, djenTexts, djenQueue, djenInfo, djenWatchInfo, readPublication };`, context);
  return context.out;
}
const { djenCollect, djenTexts, djenQueue, djenInfo, djenWatchInfo, readPublication } = browser();
const same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
const response = (status, body = {}) => ({ status, ok: status === 200, json: async () => body });
const row = (id, over = {}) => ({ id, hash: `h${id}`, numero_processo: '00000012020998160000', data_disponibilizacao: '2026-12-10', siglaTribunal: 'TJPR', destinatarioadvogados: [{ advogado: { numero_oab: '099999', uf_oab: 'PR' } }], ...over });
function api(replies) {
  const calls = [], waits = [];
  const fetchFn = async url => { calls.push(new URL(url).searchParams); const r = replies.shift(); if (r instanceof Error) throw r; return r; };
  return { calls, waits, options: { fetchFn, wait: async ms => { waits.push(ms); } } };
}
const page = (count, items) => response(200, { status: 'success', count, items });
const collect = mock => djenCollect('PR99999', '2026-12-08', '2026-12-14', mock.options);

test('OAB aceita os formatos usuais e preserva o sufixo', () => {
  for (const v of ['PR 99.999', '99999/PR', 'OAB/PR 99999', 'pr099999']) assert.equal(normalizeOab(v), 'PR99999');
  assert.equal(normalizeOab('PR 99999-A'), 'PR99999-A');
  assert.equal(normalizeOab('99999-A/PR'), 'PR99999-A');
  for (const v of ['', 'XX 1', '99999', 'PR 0', "PR 1' OR 1"]) assert.throws(() => normalizeOab(v));
});

test('o período emenda na consulta anterior e nunca recua', () => {
  assert.equal(windowStart(null, '2026-12-23'), '2026-11-24');
  assert.equal(windowStart('2026-12-22', '2026-12-23'), '2026-12-19');
  assert.equal(nextUntil('2026-12-10', '2026-12-11', '2026-12-17', '2026-12-23'), '2026-12-17');
  assert.equal(nextUntil('2026-12-20', '2026-12-17', '2026-12-18', '2026-12-23'), '2026-12-20');
  assert.throws(() => nextUntil('2026-12-10', '2026-12-12', '2026-12-17', '2026-12-23'), { status: 409 });
});

test('só metadados e endereço oficial entram no registro', () => {
  const x = validateItem({ id: 7, hash: '../x', date: '2026-12-10', texto: 'segredo', link: 'javascript:alert(1)' }, { oab: 'PR99999', from: '2026-12-08', to: '2026-12-14', now: '2026-12-14T00:00:00Z' });
  assert.equal(x.sourceReference, null);
  assert.ok(!/segredo|javascript/.test(JSON.stringify(x)));
});

test('percorre as páginas e envia os filtros certos', async () => {
  const mock = api([page(3, [row(1), row(2)]), page(3, [row(3, { data_disponibilizacao: '11/12/2026', motivo_cancelamento: 'erro' })])]);
  const items = await collect(mock);
  assert.deepEqual(items.map(i => [i.id, i.date, i.cancelled]).join('|'), '1,2026-12-10,false|2,2026-12-10,false|3,2026-12-11,true');
  assert.equal(mock.calls[0].get('numeroOab'), '99999');
  assert.equal(mock.calls[0].get('ufOab'), 'PR');
  assert.equal(mock.calls[1].get('pagina'), '2');
});

test('página vazia com total preenchido reduz o tamanho; persistindo, falha', async () => {
  const ok = api([page(1, []), page(1, [row(1)])]);
  assert.equal((await collect(ok)).length, 1);
  assert.equal(ok.calls[1].get('itensPorPagina'), '50');
  await assert.rejects(collect(api([page(1, []), page(1, []), page(1, [])])), /não entregou todas/);
  await assert.rejects(collect(api([page(5, [row(1)]), page(5, [])])), /não entregou todas/);
});

test('bloqueio, limite, queda, excesso e filtro ignorado viram erro explícito', async () => {
  await assert.rejects(collect(api([response(403)])), /conexão do Brasil/);
  const limited = api([response(429), response(429)]);
  await assert.rejects(collect(limited), /limitou/);
  assert.deepEqual(limited.waits, [60000]);
  await assert.rejects(collect(api([new TypeError('x'), new TypeError('x')])), /Sem resposta/);
  await assert.rejects(collect(api([page(1001, [row(1)])])), /Mais de 1000/);
  await assert.rejects(collect(api([page(1, [row(1, { destinatarioadvogados: [{ advogado: { numero_oab: '1', uf_oab: 'SP' } }] })])])), /não corresponde/);
  await assert.rejects(collect(api([response(200, { status: 'error' })])), /inesperada/);
});

test('falha no meio não marca o período como consultado', async () => {
  const sent = [];
  const { djenSync } = browser(async (route, options) => {
    if (route === '/api/djen') return { today: '2026-12-23', oabs: [{ oab: 'PR99999', from: '2026-12-10' }] };
    sent.push(JSON.parse(options.body)); return { created: 1 };
  });
  const mock = api([page(0, []), response(403)]);
  await assert.rejects(djenSync(mock.options), /conexão do Brasil/);
  assert.deepEqual(sent.map(s => [s.from, s.to]), [['2026-12-10', '2026-12-16']]);
});

test('a consulta percorre todas as OABs e conta o andamento', async () => {
  const sent = [], steps = [];
  const { djenSync } = browser(async (route, options) => {
    if (route === '/api/djen') return { today: '2026-12-23', oabs: [{ oab: 'PR99998', from: '2026-12-20' }, { oab: 'PR99999', from: '2026-12-10' }] };
    sent.push(JSON.parse(options.body)); return { created: 2 };
  });
  const mock = api([page(0, []), page(0, []), page(0, [])]);
  assert.equal(await djenSync({ ...mock.options, step: (i, n) => steps.push(`${i}/${n}`) }), 6);
  same(sent.map(s => [s.oab, s.from, s.to]), [['PR99998', '2026-12-20', '2026-12-23'], ['PR99999', '2026-12-10', '2026-12-16'], ['PR99999', '2026-12-17', '2026-12-23']]);
  same(steps, ['1/3', '2/3', '3/3']);
});

const pending = (id, number, availableOn, over = {}) => ({ id, number, availableOn, court: 'TJPR', organ: '3ª Vara Cível Fictícia', kind: 'Intimação', documentType: 'Intimação', status: 'Pendente', cancelled: false, ...over });
const N = ['0000001-20.2099.8.16.0000', '0000002-05.2099.8.16.0000', '0000003-87.2099.5.09.0000', '0000004-72.2099.8.16.0000', '0000005-57.2099.8.16.0000', '0000006-42.2099.5.09.0000'];

test('fila: um processo por linha, o mais antigo primeiro, com limite de referência', () => {
  const queue = djenQueue([
    pending('a', N[0], '2026-12-17'), pending('b', N[1], '2026-12-10', { documentType: 'Sentença' }), pending('c', N[0], '2026-12-02'), pending('d', N[2], '2026-12-01', { court: 'TRT9' }),
    pending('e', N[3], '2026-12-04', { organ: '1º Juizado Especial Criminal Fictício' }), pending('f', N[4], '2026-12-18', { kind: 'Pauta de julgamento', documentType: 'Outros' }),
    pending('g', N[5], '2026-12-02', { court: 'TRT9', kind: 'Lista de distribuição', documentType: 'Distribuição' }), pending('h', N[0], '2026-12-01', { status: 'Vinculado' })
  ], [{ id: 'p1', number: N[1].replace(/\D/g, ''), title: 'Fictício' }], '2026-12-30');
  same(queue.map(g => [g.number, g.items.map(x => x.id).join('')]), [[N[2], 'd'], [N[0], 'ca'], [N[5], 'g'], [N[3], 'e'], [N[1], 'b'], [N[4], 'f']]);
  same(queue[0].limits, [{ days: 5, end: '2026-12-09' }, { days: 8, end: '2026-12-14' }]);
  same(queue[1].limits, [{ days: 5, end: '2026-12-10' }, { days: 10, end: '2026-12-17' }, { days: 15, end: '2027-01-26' }]);
  same(queue.map(g => g.late), [true, true, false, true, true, false]);
  same([queue[2].limits, queue[5].limits, queue[3].limits], [[], [], []], 'lista, pauta e vara criminal não mostram limite');
  same(queue[4].flags.map(f => f[0]), ['Prazo curto pode ter vencido', 'Sentença ou acórdão']);
  assert.equal(queue[4].process.id, 'p1', 'processo cadastrado depois da consulta é reconhecido');
  assert.equal(queue[1].process, null);
});

test('fila: cancelada não conta prazo', () => {
  const [g] = djenQueue([pending('a', N[0], '2026-12-01', { cancelled: true }), pending('b', N[0], '2026-12-17')], [], '2026-12-30');
  same([g.first, g.late, g.flags.map(f => f[0])], ['2026-12-17', false, ['Há cancelada']]);
  const [only] = djenQueue([pending('a', N[0], '2026-12-01', { cancelled: true })], [], '2026-12-30');
  same([only.first, only.late, only.limits], ['2026-12-01', false, []]);
});

test('lista vazia só é boa notícia depois da consulta', () => {
  const oab = (until, checkedToday) => ({ oab: 'PR99999', until, checkedToday });
  const info = (oabs, error) => djenInfo({ oabs }, error);
  assert.equal(info([]).ok, false);
  assert.match(info([oab(null, false)]).text, /Falta a primeira consulta de PR99999.*não quer dizer/);
  assert.match(info([oab('2026-12-29', false)]).text, /Falta consultar hoje.*até 29\/12\/2026/);
  assert.match(info([oab('2026-12-30', true)], 'Sem resposta.').text, /não terminou\. Sem resposta/);
  assert.equal(info([oab('2026-12-30', true), oab(null, false)]).ok, false, 'uma OAB em dia não cobre a outra');
  same(info([oab('2026-12-30', true)]), { ok: true, text: 'Consulta de hoje feita: PR99999.' });
});

test('texto da publicação: só o que tem o mesmo código da certidão', async () => {
  const at = (id, day) => pending(id, N[0], day, { sourceReference: `https://comunicaapi.pje.jus.br/api/v1/comunicacao/h${id}/certidao` });
  const mock = api([page(3, [{ hash: 'h1', texto: 'um', destinatarios: [{ nome: ' Beltrano  Fictício ', polo: 'P' }, { nome: '' }] }, { hash: 'outro', texto: 'alheio' }, { hash: 'h2', texto: 'dois', destinatarios: null }])]);
  const texts = await djenTexts([at('1', '2026-12-10'), at('2', '2026-12-04'), at('3', '2026-12-11')], { ...mock.options, toText: v => v });
  same([...texts], [['1', { text: 'um', parties: [{ name: 'Beltrano Fictício', side: 'P' }] }], ['2', { text: 'dois', parties: [] }]]);
  same(['numeroProcesso', 'dataDisponibilizacaoInicio', 'dataDisponibilizacaoFim'].map(k => mock.calls[0].get(k)), [N[0].replace(/\D/g, ''), '2026-12-04', '2026-12-11']);
});

test('na revisão, número e data já conhecidos não viram aviso', () => {
  const text = 'Intime-se para, no prazo de 15 dias, manifestar-se.';
  assert.match(readPublication(text).notes.join(' '), /número de processo.*disponibilização/);
  same([readPublication(text, true).notes, readPublication(text, true).days], [[], 15]);
});

test('prazo sugerido é igual ao do calculador do SAN em 300 casos', async () => {
  const context = vm.createContext({});
  vm.runInContext(`${await fs.readFile(new URL('./djen-prazo.js', import.meta.url), 'utf8')}\nglobalThis.suggest = prazoSuggest;`, context);
  const cases = JSON.parse(await fs.readFile(new URL('./djen-prazo.casos.json', import.meta.url), 'utf8'));
  assert.equal(cases.length, 300);
  for (const [day, days, court, published, start, end, courtEnd] of cases) assert.equal(JSON.stringify(context.suggest(day, days, court)), JSON.stringify({ published, start, end, courtEnd }), `${day} ${days} ${court}`);
  assert.equal(context.suggest('2027-01-29', 15, 'constructor').courtEnd, null);
  for (const n of [0, 1.5, 181, NaN]) assert.throws(() => context.suggest('2027-01-29', n));
});

const named = (id, name) => row(id, { destinatarios: [{ nome: name, polo: 'P' }], destinatarioadvogados: [] });
test('empresa vigiada: só entra ligada e ativa, e a troca do nome recomeça a busca', () => {
  const c = { id: 'c1', name: 'Fictícia', legalName: 'Fictícia Comércio Ltda', watch: true, status: 'Ativo' };
  const [w] = watchList([c, { ...c, id: 'c2', watch: false }, { ...c, id: 'c3', status: 'Inativo' }]);
  assert.deepEqual([w.clientId, w.name, watchList([c]).length], ['c1', 'Fictícia Comércio Ltda', 1]);
  assert.notEqual(w.key, watchList([{ ...c, legalName: 'Outra Razão Ltda' }])[0].key);
  const x = validateItem({ id: 7, date: '2026-12-10' }, { watch: w, from: '2026-12-08', to: '2026-12-14', now: '2026-12-14T00:00:00Z' });
  assert.deepEqual([x.watchClientId, x.oab, x.reason], ['c1', '', 'Publicação localizada pelo nome Fictícia Comércio Ltda.']);
});
test('busca pelo nome: descarta outra parte e desconfia quando nada confere', async () => {
  const mock = api([page(2, [named(1, 'FICTICIA COMERCIO - ME'), named(2, 'FICTICIA OUTRA SA')]), page(2, [named(1, 'FICTICIA COMERCIO - ME'), named(4, 'FICTÍCIA COMÉRCIO')])]);
  same((await djenCollect({ name: 'Fictícia Comércio Ltda.' }, '2026-12-08', '2026-12-14', mock.options)).map(i => i.id), [1, 4]);
  assert.deepEqual([...mock.calls.map(c => c.get('nomeParte')), mock.calls[0].get('numeroOab')], ['Fictícia Comércio', 'Ficticia Comercio', null]);
  // Só homônimo na semana é resposta válida e vazia; sem as partes, a publicação segue para conferência.
  same(await djenCollect({ name: 'Alfa Teste' }, '2026-12-08', '2026-12-14', api([page(1, [named(5, 'ALFA OUTRA')])]).options), []);
  same((await djenCollect({ name: 'Alfa Teste' }, '2026-12-08', '2026-12-14', api([page(2, [named(5, 'ALFA OUTRA'), row(6, { destinatarios: [] })])]).options)).map(i => i.id), [6]);
  await assert.rejects(djenCollect({ name: 'Fictícia Comércio' }, '2026-12-08', '2026-12-14', api([page(1, [named(2, 'OUTRA EMPRESA')])]).options), /não corresponde/);
});
test('empresa que falha não impede a OAB nem as outras empresas', async () => {
  const sent = [], server = async (url, o) => { if (!o) return { today: '2026-12-14', oabs: [{ oab: 'PR99999', from: '2026-12-14' }], watches: [{ clientId: 'c1', name: 'Alfa Teste', from: '2026-12-14' }, { clientId: 'c2', name: 'Beta Teste', from: '2026-12-14' }] }; sent.push(JSON.parse(o.body)); return { created: 1 }; };
  const mock = api([page(1, [row(1)]), page(1, [named(2, 'GAMA')]), page(1, [named(3, 'BETA TESTE LTDA')])]); let failed;
  assert.equal(await browser(server).djenSync({ ...mock.options, failed: x => { failed = x; } }), 2);
  assert.deepEqual(sent.map(x => x.oab || x.watch), ['PR99999', 'c2']); assert.match(failed[0], /Alfa Teste/);
  assert.equal(djenWatchInfo({ watches: [{ name: 'Alfa', checkedToday: false }] }, [...failed]).ok, false);
});
