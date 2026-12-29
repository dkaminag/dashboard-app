// node build.mjs && node --test rotina.test.mjs. Textos e nomes fictícios.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { validateDocumentInput } from './.build/runtime/src/documents.mjs';

const read = file => fs.readFile(new URL(file, import.meta.url), 'utf8');
const names = 'readPublication,publicationDeadline,deadlineMonths,courtFromNumber,sameNumber,splitFee,overdueByClient,examText,parseExam,latestExams,silentClients,noticeTexts,noticePending';
const context = vm.createContext({ Intl });
vm.runInContext(`${await read('./djen-prazo.js')}\n${await read('./rotina.js')}\nglobalThis.out={${names}}`, context);
const app = context.out, plain = v => JSON.parse(JSON.stringify(v));

test('publicação: número, data e prazo único', () => {
  const r = app.readPublication('Processo 0001234-56.2026.8.16.0030\nData de disponibilização: 15/12/2026\nIntimem-se as partes para, no prazo de 10 (dez) dias úteis, especificarem as provas que pretendem produzir. Pena de multa de 5 dias.');
  assert.deepEqual(plain([r.numbers, r.available, r.days]), [['0001234-56.2026.8.16.0030'], '2026-12-15', 10]);
  assert.ok(r.tasks.includes('Definir as provas a produzir'));
  assert.ok(r.deadlines.some(d => d.value === 5 && !d.strong));
  assert.equal(app.courtFromNumber(r.numbers[0]), 'TJPR');
  assert.equal(app.courtFromNumber('0001234-56.2026.5.09.0303'), 'TRT9');
  assert.equal(app.courtFromNumber('0001234-56.2026.8.26.0100'), '');
  assert.ok(app.sameNumber('00012345620268160030', r.numbers[0]) && !app.sameNumber('', ''));
});
test('publicação: na dúvida não escolhe prazo', () => {
  const days = text => app.readPublication(text).days, notes = text => app.readPublication(text).notes.join(' ');
  assert.equal(days('Ao autor, no prazo de 15 dias. Após, ao réu no prazo de cinco dias.'), null);
  assert.match(notes('Ao autor, no prazo de 15 dias. Após, ao réu no prazo de cinco dias.'), /mais de um prazo/);
  assert.equal(days('Manifeste-se no prazo de 48 (quarenta e oito) horas.'), null);
  assert.match(notes('Manifeste-se no prazo de 48 horas.'), /em horas/);
  assert.equal(days('Cumpra no prazo de 30 dias corridos.'), null);
  assert.equal(days('Condeno ao pagamento de 30 dias de férias.'), null);
  assert.match(notes('Apresente resposta no prazo legal.'), /prazo legal/);
  assert.match(notes('Vista ao réu preso no prazo de 5 dias.'), /penal/);
  assert.equal(days('no prazo comum de quinze dias'), 15);
  assert.equal(app.readPublication('Disponibilizado em 31/02/2026').available, null);
  assert.equal(app.readPublication('Publicado em 16/12/2026').published, '2026-12-16');
});
test('prazo: exemplo conferido à mão, dobro, data de publicação e calendário', () => {
  const r = app.publicationDeadline({ dateKind: 'available', dateValue: '2026-12-15', days: 10, court: 'TJPR' });
  assert.deepEqual(plain(r.counted), ['2026-12-17', '2026-12-18', '2027-01-21', '2027-01-22', '2027-01-25', '2027-01-26', '2027-01-27', '2027-01-28', '2027-01-29', '2027-02-01']);
  assert.deepEqual([r.end, r.target, r.courtEnd], ['2027-02-01', '2027-01-28', '2027-02-02']);
  assert.equal(app.publicationDeadline({ dateKind: 'published', dateValue: '2026-12-16', days: 10, court: '' }).end, '2027-02-01');
  assert.equal(app.publicationDeadline({ dateKind: 'available', dateValue: '2026-12-15', days: 5, double: true, court: '' }).end, '2027-02-01');
  assert.throws(() => app.publicationDeadline({ dateKind: 'published', dateValue: '2026-12-19', days: 5, court: '' }));
  const months = plain(app.deadlineMonths(r.published, r)), cells = months.flatMap(m => m.weeks.flat().filter(Boolean));
  assert.deepEqual(months.map(m => m.key), ['2026-12', '2027-01', '2027-02']);
  assert.equal(cells.length, 31 + 31 + 28);
  assert.deepEqual(['on', 'end', 'start'].map(k => cells.filter(c => c.kind === k).length), [9, 1, 1]);
  assert.equal(months[1].weeks[0].findIndex(Boolean), 5); // 01/01/2027 é sexta-feira
});
test('parcelas: centavos fecham e fim de mês não escorrega', () => {
  const rows = plain(app.splitFee({ total: 1000, count: 3, first: '2027-01-31' }));
  assert.deepEqual(rows.map(r => [r.amount, r.dueDate]), [[333.34, '2027-01-31'], [333.33, '2027-02-28'], [333.33, '2027-03-31']]);
  for (let i = 1; i <= 60; i += 1) assert.equal(app.splitFee({ total: 4999.99, count: i, first: '2026-12-10' }).reduce((n, r) => n + Math.round(r.amount * 100), 0), 499999);
  assert.throws(() => app.splitFee({ total: 10, count: 61, first: '2027-01-01' }));
});
test('honorários vencidos: só receita de honorários, em aberto e vencida', () => {
  const e = x => ({ clientId: 'a', direction: 'Receita', category: 'Honorários fixos', status: 'Faturado', dueDate: '2026-12-01', amount: 100.1, description: 'P', ...x });
  const g = plain(app.overdueByClient([e({}), e({ amount: 200.2, dueDate: '2026-11-24' }), e({ status: 'Recebido' }), e({ status: 'Cancelado' }), e({ dueDate: '2026-12-24' }), e({ direction: 'Despesa' }), e({ category: 'Custas' }), e({ dueDate: null })], '2026-12-24'));
  assert.deepEqual([g.length, g[0].entries.length, g[0].total, g[0].days], [1, 2, 300.3, 30]);
  assert.equal(app.noticePending(app.noticeTexts.fee({ name: 'Ana', ...g[0], brl: String })), false);
});
test('perícia: ficha vai e volta, e vale a versão mais nova', () => {
  const exam = { kind: 'Médica', expert: 'Dr. Teste: perito', assistant: '', date: '2027-02-10', time: '09:30', place: 'Rua A,\n10', questionsDue: '', reportDue: '', status: 'Agendada', notes: '' };
  assert.deepEqual(plain(app.parseExam(app.examText(exam, 'x'))), { ...exam, place: 'Rua A, 10' });
  const d = (id, name, createdAt) => ({ id, name, createdAt, processId: 'p' });
  assert.deepEqual(plain(app.latestExams([d(1, 'Controle de perícia - a.txt', '2026-01-01'), d(2, 'Controle de perícia - a.txt', '2026-02-01'), d(3, 'Controle de perícia - b.txt', '2026-01-01'), d(4, 'x.pdf', '2026-03-01')])).map(x => x.id), [2, 3]);
  assert.equal(app.noticePending(app.noticeTexts.exam({ name: 'Ana', title: 'T', exam })), false);
  assert.equal(app.noticePending(app.noticeTexts.exam({ name: 'Ana', title: 'T', exam: { ...exam, time: '' } })), true);
});
test('clientes sem notícia: último aviso, cadastro e quem fica de fora', () => {
  const clients = ['a', 'b', 'c', 'd'].map(id => ({ id, status: id === 'd' ? 'Inativo' : 'Ativo' }));
  const processes = [['1', 'a', 'Ativo'], ['2', 'b', 'Ativo'], ['3', 'c', 'Encerrado'], ['4', 'd', 'Ativo']].map(([id, clientId, status]) => ({ id, clientId, status, createdAt: '2026-10-01' }));
  const documents = [{ name: 'Aviso ao cliente - andamento 2026-12-20.txt', processId: '1', createdAt: '2026-12-20' }, { name: 'RG.pdf', processId: '2', createdAt: '2026-12-23' }, { name: 'Aviso ao cliente - cobrança 2026-12-23.txt', processId: '2', createdAt: '2026-12-23' }];
  const r = plain(app.silentClients({ clients, processes, documents, today: '2026-12-24', dayOf: x => x }));
  assert.deepEqual(r.map(x => [x.client.id, x.last, x.days]), [['b', null, 84], ['a', '2026-12-20', 4]]);
});
test('o servidor aceita os nomes dos arquivos gravados', () => {
  for (const name of ['Publicação 2026-12-15.txt', 'Controle de perícia - daa80b8c.txt', 'Aviso ao cliente - cobrança 2026-12-24.txt']) assert.equal(validateDocumentInput({ name, processId: 'p', mimeType: 'text/plain', contentBase64: 'YQ==' }, new Set(['p'])).ok, true);
});
