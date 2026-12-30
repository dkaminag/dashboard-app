// node build.mjs && node --test atendimento.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { createIndices, parseSeries } from './.build/runtime/src/indices.mjs';
import { validateDocumentInput } from './.build/runtime/src/documents.mjs';

const read = file => fs.readFile(new URL(file, import.meta.url), 'utf8');
const { series, casos } = JSON.parse(await read('./debito.casos.json'));
const context = vm.createContext({ TextEncoder, Intl });
vm.runInContext(`${await read('./debito.js')}\n${await read('./docx.js')}\n${await read('./atendimento-textos.js')}\n${await read('./atendimento-view.js')}\nglobalThis.out={debtUpdate,debtStatement,parseMoney,parseInstallments,docxFile,powerOfAttorney,feeAgreement,interviewRecord,caseFileName,caseFileStatus,missingMessage,whatsappLink,CASE_FILES,CASE_QUESTIONS};`, context);
const app = context.out;
const plain = value => JSON.parse(JSON.stringify(value));
const indices = { ipca: parseSeries(series[433]), taxaLegal: parseSeries(series[29543]) };
const text = blocks => blocks.map(b => b.h || b.p || b.table.flat().join(' ')).join('\n');

test('débito confere com 200 casos calculados por outro método', () => {
  assert.equal(casos.length, 200);
  for (const [principal, from, interestFrom, to, corrected, interest] of casos) {
    const r = app.debtUpdate({ principal: Number(principal), from, interestFrom, to }, indices);
    assert.deepEqual([r.corrected.toFixed(2), r.interestValue.toFixed(2)], [corrected, interest], `${principal} ${from} ${interestFrom} ${to}`);
  }
});
test('débito: mês cheio, dia proporcional e mês com taxa zero', () => {
  // Setembro/2024: IPCA 0,44% e taxa legal 0,676227%. De 31/08 a 30/09 há 30 dias de juros.
  const full = app.debtUpdate({ principal: 1000, from: '2024-09-01', interestFrom: '2024-08-31', to: '2024-09-30' }, indices);
  assert.deepEqual([full.corrected, full.interestValue], [1000, 6.76]);
  const day = app.debtUpdate({ principal: 100000, from: '2024-09-10', to: '2024-09-11' }, indices);
  assert.equal(day.interestValue, 22.54);
  assert.equal(app.debtUpdate({ principal: 1000, from: '2025-02-28', to: '2025-03-31' }, indices).interestValue, 0);
});
test('débito: art. 523, juros do contrato e recusas', () => {
  const r = app.debtUpdate({ principal: 1000, from: '2024-09-10', to: '2024-09-10', art523: true, penalty: 2 }, indices);
  assert.deepEqual([r.penaltyValue, r.fine523, r.fees523, r.total], [20, 102, 102, 1224]);
  assert.equal(app.debtUpdate({ principal: 1000, from: '2024-08-31', to: '2024-09-30', interest: 'contract', monthlyRate: 1 }, { ...indices, ipca: { '2024-08': 0 } }).interestValue, 10);
  assert.throws(() => app.debtUpdate({ principal: 1000, from: '2024-08-29', to: '2024-09-10' }, indices), /30\/08\/2024/);
  assert.throws(() => app.debtUpdate({ principal: 1000, from: '2026-11-10', to: '2027-01-10' }, indices), /ainda não divulgad/);
  assert.throws(() => app.debtUpdate({ principal: 1000, from: '2026-02-30', to: '2026-03-10' }, indices), /datas/);
  assert.throws(() => app.debtUpdate({ principal: 1000, from: '2025-02-10', to: '2025-01-10' }, indices), /posterior/);
});
test('parcelas somam e os juros respeitam a citação', () => {
  const installments = app.parseInstallments('10/09/2024 1.500,00\n10/03/2025; R$ 1500');
  const { parts, totals } = app.debtStatement({ installments, to: '2025-04-10', interestFrom: '2025-01-15', interest: 'legal', penalty: 0 }, indices);
  assert.equal(totals.principal, 3000);
  assert.equal(parts[0].rows.find(r => r.days).month, '2025-01');
  assert.equal(parts[1].rows[0].month, '2025-03');
  assert.equal(totals.total, Number((parts[0].total + parts[1].total).toFixed(2)));
  for (const bad of ['', '10/09/2024', '2024-09-10 100', '10/09/2024 1,500.00']) assert.throws(() => app.parseInstallments(bad));
  assert.deepEqual(['1.500,5', '3500', '1.50', '-5', 'abc'].map(app.parseMoney), [1500.5, 3500, null, null, null]);
});
test('índices: usa cache, e falha do Banco Central não vira estimativa', async () => {
  let calls = 0, now = Date.parse('2026-12-24T12:00:00Z');
  const load = createIndices({ now: () => now, fetchFn: async url => { calls += 1; return { ok: true, json: async () => series[url.includes('.433/') ? 433 : 29543] }; } });
  assert.equal((await load()).ipca['2026-11'], 0.36);
  await load(); assert.equal(calls, 2);
  now += 7 * 3600000; await load(); assert.equal(calls, 4);
  for (const fetchFn of [async () => ({ ok: false, status: 500 }), async () => { throw new Error('rede'); }, async () => ({ ok: true, json: async () => [] }), async () => ({ ok: true, json: async () => [{ data: '01/09/2024', valor: '' }] })]) await assert.rejects(createIndices({ fetchFn })(), { status: 503 });
});
test('pasta: item, nome aceito pelo servidor e mensagem só do que falta', () => {
  const name = app.caseFileName('Contrato/aditivo [1]', `a/b${'x'.repeat(300)}.pdf`);
  const ok = validateDocumentInput({ name, mimeType: 'application/pdf', contentBase64: 'YQ==' });
  assert.ok(ok.ok && name.startsWith('[Contrato aditivo 1] ') && name.endsWith('.pdf'), ok.error);
  for (const item of Object.values(app.CASE_FILES).flat()) {
    const status = app.caseFileStatus([item, 'Outro'], [{ name: app.caseFileName(item, 'foto.jpg') }, { name: 'solto.pdf' }]);
    assert.deepEqual([plain(status.missing), status.other.length], [['Outro'], 1], item);
  }
  const message = app.missingMessage('Maria da Silva', ['CTPS', 'Holerites']);
  assert.ok(message.startsWith('Olá, Maria!') && message.includes('• CTPS\n• Holerites'));
  assert.ok(app.whatsappLink('(45) 99999-0000', 'a & b').startsWith('https://wa.me/5545999990000?text=a%20%26%20b'));
  assert.ok(app.whatsappLink('+595 981 000000', 'x').startsWith('https://wa.me/595981000000'));
  assert.equal(app.whatsappLink('9999', 'x'), null);
});
test('minutas: lacuna fica visível e só entra poder marcado', () => {
  const base = { kind: 'Pessoa física', name: 'Fulano Fictício', powers: ['transigir', 'dar quitação'], scope: ['primeira instância'], fixedFee: '', successFee: '20', substitution: false };
  const power = text(app.powerOfAttorney(base)), contract = text(app.feeAgreement(base));
  assert.ok(power.includes('[PREENCHER: CPF]') && power.includes('transigir e dar quitação') && !power.includes('receber citação') && !power.includes('undefined'));
  assert.ok(text(app.powerOfAttorney({ ...base, powers: [] })).includes('não confere os poderes especiais'));
  assert.ok(contract.includes('20% sobre o proveito') && !contract.includes('valor fixo') && !contract.includes('undefined') && contract.includes('[PREENCHER: como ficam os honorários]'));
  const record = text(app.interviewRecord({ name: 'Fulano', area: 'Cível', answers: [['Pergunta', '']], documents: [], story: 'x' }));
  assert.ok(record.includes('Não respondida') && !record.includes('undefined'));
});
test('Word gerado é um pacote válido e escapa o texto', async () => {
  const bytes = app.docxFile([{ h: 'Título', center: true }, { p: 'a <b> & "c"\nlinha [PREENCHER: CPF]' }, { table: [['A', 'B'], ['1', '2']] }]);
  await fs.writeFile('.build/teste.docx', bytes);
  assert.equal(Buffer.from(bytes.slice(0, 4)).toString('hex'), '504b0304');
  assert.ok(Buffer.from(bytes).includes('a &lt;b&gt; &amp; &quot;c&quot;'));
});
test('Word sai numerado, com timbre só quando há nome do escritório', async () => {
  const long = Array.from({ length: 60 }, (_, i) => ({ p: `Parágrafo fictício ${i + 1} com texto suficiente para ocupar a linha inteira do documento de teste.` }));
  const bytes = app.docxFile(long, { name: 'Escritório "Fictício" & Filhos', lines: ['Rua A, 10', '', 'contato@exemplo.test'] });
  await fs.writeFile('.build/timbre.docx', bytes);
  const withHead = Buffer.from(bytes).toString(), plainDoc = Buffer.from(app.docxFile([{ p: 'x' }])).toString();
  assert.ok(withHead.includes('Escritório &quot;Fictício&quot; &amp; Filhos') && withHead.includes('Rua A, 10 · contato@exemplo.test'));
  assert.ok(withHead.includes('NUMPAGES') && plainDoc.includes('NUMPAGES'));
  assert.ok(!plainDoc.includes('header1.xml'));
});
test('Word com logotipo: imagem no cabeçalho, na proporção do arquivo', async () => {
  const logo = new Uint8Array(await fs.readFile(new URL('./logo.png', import.meta.url))), bytes = app.docxFile([{ h: 'Título', center: true }, { p: 'Texto fictício.' }], { logo, lines: ['Rua A, 10', 'contato@exemplo.test'] });
  await fs.writeFile('.build/logo.docx', bytes);
  const out = Buffer.from(bytes), view = new DataView(logo.buffer), [, cx, cy] = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(out.toString());
  assert.ok(out.includes(Buffer.from(logo)) && out.includes('media/logo.png') && Math.abs(cx / cy - view.getUint32(16) / view.getUint32(20)) < 0.001);
});
