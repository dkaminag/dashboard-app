// CNPJ e leitura da certidão trabalhista. Uso: node --test vigilancia.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { cnpjFormat, cnpjValid } from './cnpj.mjs';

const read = f => fs.readFileSync(new URL(`./${f}`, import.meta.url), 'utf8').replace(/^export /gm, '');
const ctx = vm.createContext({ Date, Intl });
vm.runInContext(`${['djen-prazo.js', 'importar.js', 'rotina.js', 'cnpj.mjs', 'casos.js', 'vigilancia.js'].map(read).join('\n')};this.api={companyKey,searchName,nameMatches,searchNames,nameNear,laborDue,readCertificate}`, ctx);
const t = ctx.api, OWN = '11.222.333/0001-81', A = '0000001-34.2024.8.16.0030', client = { cnpj: OWN, legalName: 'Fictícia Comércio Ltda' };

test('CNPJ: dígitos, formato com letras e erros', () => {
  for (const v of [OWN, '11222333000181', '12.ABC.345/01DE-35', '12abc34501de35']) assert.ok(cnpjValid(v), v);
  for (const v of ['11.222.333/0001-82', '00000000000000', '11111111111111', '123', '', '12ABC34501DE36']) assert.ok(!cnpjValid(v), v);
  assert.equal(cnpjFormat('12abc34501de35'), '12.ABC.345/01DE-35');
});
test('nomes: tipo societário, acento e pontuação não atrapalham', () => {
  assert.ok(t.nameMatches('FICTICIA COMERCIO S.A.', 'Fictícia Comércio Ltda')); assert.ok(!t.nameMatches('FICTICIOS COMERCIO', 'Fictícia Comércio'));
  assert.deepEqual(['Alfa Ltda. - ME', 'Alfa S/A', 'Casa Sa Brasil'].map(t.searchName), ['Alfa', 'Alfa', 'Casa Sa Brasil']);
  assert.equal(t.searchName('Alfa Ltda - Em Recuperação Judicial'), 'Alfa');
  assert.deepEqual([[...t.searchNames('Construção Alfa Ltda')], [...t.searchNames('Alfa Ltda')]], [['Construção Alfa', 'Construcao Alfa'], ['Alfa']]);
});
test('certidão: separa cadastrada, nova e número errado', () => {
  const r = t.readCertificate(`CNPJ ${OWN}\n${A}\n0000002-82.2025.8.16.0030\n0000001-99.2024.8.16.0030`, client, [{ number: A, title: 'Conhecida' }]);
  assert.deepEqual(JSON.parse(JSON.stringify([r.known.map(p => p.title), r.missing, r.wrong, r.confirmed])), [['Conhecida'], ['0000002-82.2025.8.16.0030'], ['0000001-99.2024.8.16.0030'], true]);
});
test('certidão: negativa, de outra empresa, sem identificação e texto solto', () => {
  assert.equal(t.readCertificate(`Fictícia Comércio: não possui ações trabalhistas`, client, []).none, true);
  assert.equal(t.readCertificate('Certidão: nada consta em nome da parte', client, []).confirmed, false);
  assert.throws(() => t.readCertificate(`CNPJ 11.444.777/0001-61 nada consta`, client, []), /outra empresa/);
  assert.throws(() => t.readCertificate('Certidão positiva. Constam os seguintes: RT 123/2005. Não constam outras.', client, []), /Não achei/);
  assert.throws(() => t.readCertificate('um texto qualquer sem relação', client, []), /Não achei/); assert.throws(() => t.readCertificate('', client, []), /Cole/);
});
test('lembrete semanal só para empresa vigiada e ativa', () => {
  const c = (id, over) => ({ id, watch: true, type: 'Empresa', status: 'Ativo', ...over });
  assert.deepEqual([...t.laborDue([c('a'), c('b', { laborCheckedAt: '2026-12-23' }), c('c', { laborCheckedAt: '2026-12-24' }), c('d', { watch: false }), c('e', { status: 'Inativo' }), c('f', { type: 'Pessoa física' })], '2026-12-30')].map(x => x.id), ['a', 'b']);
});
