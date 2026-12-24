// node build.mjs && node --test djen.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { nextUntil, normalizeOab, validateItem, windowStart } from './.build/runtime/src/djen.mjs';

const source = await fs.readFile(new URL('./djen-view.js', import.meta.url), 'utf8');
function browser(api = async () => ({})) {
  const context = vm.createContext({ URLSearchParams, AbortSignal, setTimeout, api, fetch: () => { throw new Error('rede real'); } });
  vm.runInContext(`${source}\nglobalThis.out = { djenCollect, djenSync };`, context);
  return context.out;
}
const { djenCollect } = browser();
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

test('prazo sugerido é igual ao do calculador do SAN em 300 casos', async () => {
  const context = vm.createContext({});
  vm.runInContext(`${await fs.readFile(new URL('./djen-prazo.js', import.meta.url), 'utf8')}\nglobalThis.suggest = prazoSuggest;`, context);
  const cases = JSON.parse(await fs.readFile(new URL('./djen-prazo.casos.json', import.meta.url), 'utf8'));
  assert.equal(cases.length, 300);
  for (const [day, days, court, published, start, end, courtEnd] of cases) assert.equal(JSON.stringify(context.suggest(day, days, court)), JSON.stringify({ published, start, end, courtEnd }), `${day} ${days} ${court}`);
  assert.equal(context.suggest('2027-01-29', 15, 'constructor').courtEnd, null);
  for (const n of [0, 1.5, 181, NaN]) assert.throws(() => context.suggest('2027-01-29', n));
});
