// Linha do tempo, próximo passo, calendário, roteiros, prescrição e busca. Uso: node --test casos.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const ctx = vm.createContext({ Date, Intl });
vm.runInContext(`${['djen-prazo.js', 'importar.js', 'rotina.js', 'atendimento-textos.js', 'casos.js'].map(f => fs.readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')).join('\n')}
const CASE_LIST_NAME = 'Lista de documentos do caso.txt';this.api={ROTEIROS,roteiroSteps,PRESCRICOES,prescricaoLimit,prescricaoAlerts,monthGrid,monthShift,dayMark,caseTimeline,nextSteps,searchItems,openDay,qty,CASE_FILES,CASE_QUESTIONS,AREAS}`, ctx);
const t = ctx.api, same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
const rule = name => t.PRESCRICOES.find(r => r.name.startsWith(name));

test('prescrição: anos, dias, 29 de fevereiro e alertas', () => {
  assert.equal(t.prescricaoLimit(rule('Verbas trabalhistas'), '2025-03-08'), '2027-03-08');
  assert.equal(t.prescricaoLimit(rule('Dívida líquida'), '2024-02-29'), '2029-03-01');
  assert.equal(t.prescricaoLimit(rule('Vício aparente em produto ou serviço durável'), '2026-12-01'), '2027-03-01');
  assert.throws(() => t.prescricaoLimit(rule('Verbas'), ''), /data/);
  same(t.prescricaoAlerts('2027-03-08', '2026-12-30').map(a => a.dueDate), ['2027-01-07', '2027-03-01']);
  same(t.prescricaoAlerts('2027-01-03', '2026-12-30'), []);
  for (const r of t.PRESCRICOES) assert.ok(r.base && r.from && (r.years || r.days) && t.AREAS.includes(r.area), r.name);
});
test('roteiro: só dia útil, para a frente na preparação do caso e para trás antes da audiência', () => {
  for (const r of t.ROTEIROS) {
    assert.ok(!r.area || t.AREAS.includes(r.area), r.name);
    const steps = t.roteiroSteps(r, '2027-03-12');
    assert.ok(steps.every(s => t.openDay(s.dueDate) && s.title.length > 3), r.name);
    if (r.before) assert.ok(steps.every(s => s.dueDate < '2027-03-12'));
  }
  assert.equal(t.roteiroSteps(t.ROTEIROS[0], '2026-12-25')[0].dueDate, '2026-12-28');
  assert.throws(() => t.roteiroSteps(t.ROTEIROS[0], ''), /data/);
});
test('calendário: semanas completas, virada do ano, feriado e suspensão', () => {
  for (const m of ['2026-02', '2026-12', '2027-01', '2027-05', '2028-02']) {
    const days = t.monthGrid(m), last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
    assert.equal(days.length % 7, 0); assert.equal(new Date(`${days[0]}T00:00:00Z`).getUTCDay(), 0); assert.equal(days.filter(d => d.startsWith(m)).length, last, m);
  }
  assert.equal(t.monthShift('2026-12', 1), '2027-01'); assert.equal(t.monthShift('2027-01', -1), '2026-12');
  same(['2026-12-25', '2026-12-20', '2027-01-20', '2027-01-21', '2027-03-10'].map(t.dayMark), ['Feriado', 'Prazos suspensos', 'Prazos suspensos', '', '']);
});
test('linha do tempo: ordem, só a ficha mais nova e nada da lista interna', () => {
  const doc = (name, createdAt, mimeType = 'text/plain') => ({ id: name, name, createdAt, mimeType });
  const items = t.caseTimeline({
    process: { createdAt: '2026-12-01T12:00:00Z' },
    djen: [{ availableOn: '2026-12-18', kind: 'Intimação', documentType: 'Sentença', organ: 'Vara Fictícia', sourceReference: 'https://exemplo.invalid/c' }],
    tasks: [{ title: 'Feita', status: 'Concluída', updatedAt: '2026-12-18T13:00:00Z' }, { title: 'Aberta', status: 'Pendente', updatedAt: '2026-12-29T13:00:00Z' }],
    documents: [doc('Lista de documentos do caso.txt', '2026-12-20T12:00:00Z'), doc('Anotação 2026-12-18 1.txt', '2026-12-18T15:00:00Z'), doc('Aviso ao cliente - andamento 2026-12-19.txt', '2026-12-19T12:00:00Z'), doc('[CTPS] carteira.pdf', '2026-12-02T12:00:00Z', 'application/pdf'), doc('ata.docx', '2026-12-02T11:00:00Z', 'application/msword')],
    finance: [{ category: 'Custas', amount: 10, status: 'Pago', settledAt: '2026-12-05' }, { category: 'Honorários fixos', amount: 5, status: 'Previsto', dueDate: '2027-01-05' }]
  }, { dayOf: v => v ? String(v).slice(0, 10) : '', brl: v => `R$ ${v}` });
  assert.ok(items.every((x, i) => !i || items[i - 1].day >= x.day));
  const titles = items.map(x => x.title);
  assert.ok(titles.indexOf('Anotação') < titles.indexOf('Feita')); assert.ok(!titles.some(x => /Aberta|Lista de documentos|Honorários/.test(x)));
  assert.equal(titles.at(-1), 'Processo cadastrado na Central'); assert.ok(items.find(x => x.title === 'Intimação: Sentença').hot);
  same(items.filter(x => /carteira|ata/.test(x.title)).map(x => [x.title, x.linkText, x.link.endsWith('?ver=1')]), [['CTPS: carteira.pdf', 'Abrir', true], ['ata.docx', 'Baixar', false]]);
});
test('próximo passo: o mais próximo entre tarefa aberta e prazo do processo', () => {
  const steps = t.nextSteps([{ id: 'p1', nextDeadline: '2027-01-10', nextAction: 'Quesitos' }, { id: 'p2' }, { id: 'p3' }], [{ processId: 'p1', title: 'Antes', dueDate: '2027-01-05', status: 'Pendente' }, { processId: 'p2', title: 'Sem data', status: 'Pendente' }, { processId: 'p3', title: 'Feita', dueDate: '2027-01-01', status: 'Concluída' }]);
  same([...steps].map(([id, x]) => [id, x.title, x.date]), [['p1', 'Antes', '2027-01-05'], ['p2', 'Sem data', '']]);
});
test('busca: sem acento, por parte do número e só o que a pessoa pode ver', () => {
  const data = { processes: [{ id: 'p1', title: 'João x Loja', number: '0000001-34.2024.8.16.0030', clientName: 'João' }], clients: [{ id: 'c1', name: 'João da Silva', phone: '(45) 98888-7777' }], tasks: [{ id: 't1', title: 'Ligar para João', status: 'Concluída' }, { id: 't2', title: 'Contestar', status: 'Pendente', processId: 'p1' }], documents: [{ id: 'd1', name: 'rg.pdf', processId: 'p1' }], screens: [{ view: 'finance', title: 'Financeiro' }] };
  const find = q => t.searchItems(q, data).flatMap(g => g.items.map(x => x.title));
  same(find('joao'), ['João x Loja', 'João da Silva']); same(find('0001342024'), ['João x Loja']); same(find('988887777'), ['João da Silva']); same(find('finan'), ['Financeiro']); same(find('contes'), ['Contestar']); same(find('  '), []); same(find('zzz'), []);
});
test('listas de documentos e perguntas existem para as áreas novas', () => {
  for (const area of ['Família e sucessões', 'Previdenciário']) { assert.ok(t.CASE_FILES[area].length > 5); assert.ok(t.CASE_QUESTIONS[area].length > 4); }
  same([t.qty(1, 'dia'), t.qty(2, 'dia'), t.qty(0, 'intimação', 'intimações')], ['1 dia', '2 dias', '0 intimações']);
});
