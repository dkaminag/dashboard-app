// Importação de planilha, agenda .ics e DataJud. Uso: node --test uso.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { cnjValid, createDatajud, datajudAlias } from './datajud.mjs';

const ctx = vm.createContext({ TextEncoder, Date });
vm.runInContext(`${fs.readFileSync(new URL('./importar.js', import.meta.url), 'utf8')};this.api={planImport,readTable,calendarFile,cnjCheck,importDate}`, ctx);
const { planImport, readTable, calendarFile, cnjCheck, importDate } = ctx.api;
const same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
const A = '0000001-34.2024.8.16.0030', B = '0000002-82.2025.8.16.0030';

test('tabela: separadores, aspas e quebra de linha dentro da célula', () => {
  same(readTable('\uFEFFa;b\r\n"x;1";"diz ""oi"""\r\n;;\r\n'), [['a', 'b'], ['x;1', 'diz "oi"']]);
  same(readTable('a\tb\n"linha 1\nlinha 2"\tz'), [['a', 'b'], ['linha 1\nlinha 2', 'z']]);
});
test('datas: aceita dd/mm/aaaa e recusa dia inexistente', () => {
  assert.equal(importDate('5/2/2027 10:00'), '2027-02-05'); assert.equal(importDate('30/02/2027'), null); assert.equal(importDate('a definir'), null);
});
test('importação: separa novo, existente e recusado', () => {
  const p = planImport(`Cliente\tNº Processo/Assunto\tÁrea\tParte Contrária\tPrazo Fatal\nÁlfa Ltda\t${A}\tTRABALHISTA\tZé\t05/02/2027\nalfa ltda\t${B}\tCível\tZé\tlogo\nBeta\t0000001-99.2024.8.16.0030\t\t\t\n\t${A}\t\t\t\nExistente\t${A}\t\t\t`, { clients: [{ id: 'c1', name: 'Existente' }], processes: [] });
  same(p.newClients.map(c => c.client.name), ['Álfa Ltda', 'Beta']);
  same(p.rows.map(r => r.state), ['novo', 'novo', 'fora', 'fora', 'existe']);
  same([p.rows[0].process.area, p.rows[0].process.nextDeadline, p.rows[0].label], ['Trabalhista', '2027-02-05', 'Álfa Ltda x Zé']);
  assert.match(p.rows[1].warn, /não lido/);
});
test('importação: exige títulos e coluna Cliente', () => {
  assert.throws(() => planImport('x\ty\n1\t2'), /Cliente/); assert.throws(() => planImport('Cliente'), /linhas de baixo/); assert.throws(() => planImport(''), /títulos/);
});
test('agenda: linhas de até 75 bytes, dia inteiro e texto escapado', () => {
  const ics = calendarFile([{ id: 't1', date: '2026-12-31', title: `Prazo; réu, ${'ação '.repeat(30)}`, note: 'a\nb' }], new Date('2026-12-29T12:00:00Z'));
  assert.ok(ics.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
  assert.match(ics, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/); assert.match(ics, /Prazo\\; réu\\,/); assert.match(ics, /DTSTAMP:20261229T120000Z/);
});
test('número CNJ: tela e servidor concordam', () => { for (const n of [A, B, '0000001-99.2024.8.16.0030', '', '123']) assert.equal(cnjCheck(n), cnjValid(n)); assert.ok(cnjValid('0000832-35.2018.4.01.3202')); });
test('DataJud: tribunal pelo número', () => {
  const at = s => datajudAlias(`00000000000000`.slice(0, 13) + s + '0000');
  same(['816', '404', '509', '300', '826', '807', '500', '616'].map(at), ['tjpr', 'trf4', 'trt9', 'stj', 'tjsp', 'tjdft', 'tst', null]);
});
test('DataJud: envia só o número, ordena e não inventa', async () => {
  let sent; const reply = (status, body) => async (url, o) => { sent = { url, body: JSON.parse(o.body) }; return new Response(JSON.stringify(body), { status }); };
  const src = { numeroProcesso: A.replace(/\D/g, ''), grau: 'G1', classe: { nome: 'Classe' }, movimentos: [{ nome: 'Antigo', dataHora: '2024-01-01T00:00:00Z' }, { nome: 'Novo', dataHora: '2025-01-01T00:00:00Z' }] };
  const r = await createDatajud({ fetchImpl: reply(200, { hits: { hits: [{ _source: src }, { _source: { ...src, numeroProcesso: '1' } }] } }) })(A);
  same([r.court, r.records.length, r.records[0].movements[0].name], ['TJPR', 1, 'Novo']);
  same(sent, { url: 'https://api-publica.datajud.cnj.jus.br/api_publica_tjpr/_search', body: { size: 10, query: { match: { numeroProcesso: '00000013420248160030' } } } });
  for (const [status, body, expected] of [[401, {}, /chave/], [429, {}, /limitou/], [500, {}, /erro/], [200, {}, /erro/], [200, { timed_out: true, hits: { hits: [] } }, /erro/]]) await assert.rejects(createDatajud({ fetchImpl: reply(status, body) })(A), expected);
  await assert.rejects(createDatajud({ fetchImpl: async () => { throw new Error('x'); } })(A), /não respondeu/);
  await assert.rejects(createDatajud()('123'), e => e.status === 400);
});
