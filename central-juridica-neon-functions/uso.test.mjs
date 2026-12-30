// Importação de planilha, agenda .ics e DataJud. Uso: node --test uso.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { deflateRawSync } from 'node:zlib';
import { cnjValid, createDatajud, datajudAlias } from './datajud.mjs';

const ctx = vm.createContext({ TextEncoder, TextDecoder, DataView, Uint8Array, Blob, Response, DecompressionStream, Date, Intl });
vm.runInContext(`${['planilha.js', 'importar.js'].map(f => fs.readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')).join('\n')};this.api={planImport,readTable,readSpreadsheet,calendarFile,cnjCheck,importDate}`, ctx);
const { planImport, readTable, readSpreadsheet, calendarFile, cnjCheck, importDate } = ctx.api;
const same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
const A = '0000001-34.2024.8.16.0030', B = '0000002-82.2025.8.16.0030';
const plan = (text, options) => planImport([{ name: 'Texto colado', rows: readTable(text) }], options);

// Planilha fictícia no formato do Excel, comprimida como ele faz.
function xlsx(files) {
  const parts = [], directory = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text)), title = Buffer.from(name), local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(Buffer.byteLength(text), 22); local.writeUInt16LE(title.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(Buffer.byteLength(text), 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(local, title, data); directory.push(entry, title); at += 30 + title.length + data.length;
  }
  const end = Buffer.alloc(22), list = Buffer.concat(directory);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, list, end]));
}
const cell = (ref, text) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;
const WORKBOOK = xlsx({
  'xl/workbook.xml': '<workbook><sheets><sheet name="Painel" sheetId="1" r:id="rId1"/><sheet name="Processos" sheetId="2" r:id="rId2"/><sheet name="Prazos_Audiencias" sheetId="3" r:id="rId3"/><sheet name="Pendencias_Docs" sheetId="4" r:id="rId4"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships>' + [1, 2, 3, 4].map(n => `<Relationship Id="rId${n}" Target="worksheets/sheet${n}.xml"/>`).join('') + '</Relationships>',
  'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>',
  'xl/sharedStrings.xml': `<sst><si><t>Cliente</t></si><si><r><t>Álfa </t></r><r><t>&amp; Cia</t></r></si><si><t>${A}</t></si></sst>`,
  'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1">${cell('A1', 'CENTRAL JURÍDICA')}</row></sheetData></worksheet>`,
  'xl/worksheets/sheet2.xml': `<worksheet><sheetData><row r="1">${cell('A1', 'Carteira do escritório')}</row><row r="3">${cell('A3', 'ID')}<c r="B3" t="s"><v>0</v></c>${cell('C3', 'Nº Processo/Assunto')}${cell('D3', 'Área')}${cell('E3', 'Prazo Fatal')}</row><row r="4">${cell('A4', '1')}<c r="B4" t="s"><v>1</v></c><c r="C4" t="s"><v>2</v></c>${cell('D4', 'Inventário')}<c r="E4" s="1"><v>46423</v></c></row></sheetData></worksheet>`,
  'xl/worksheets/sheet3.xml': `<worksheet><sheetData><row r="1">${cell('A1', 'Nº Processo')}${cell('B1', 'Cliente')}${cell('C1', 'Tipo de compromisso')}${cell('D1', 'Data/Hora Limite')}${cell('E1', 'Status')}</row><row r="2">${cell('A2', A)}${cell('B2', 'Álfa &amp; Cia')}${cell('C2', 'Audiência')}<c r="D2" s="2"><v>46423.364583333336</v></c></row><row r="3">${cell('A3', A)}${cell('B3', 'Álfa &amp; Cia')}${cell('C3', 'Prazo antigo')}<c r="D3" s="2"><v>45000</v></c></row><row r="4">${cell('A4', A)}${cell('B4', 'Álfa &amp; Cia')}${cell('C4', 'Prazo')}<c r="D4" s="2"><v>46430</v></c>${cell('E4', 'Cumprido')}</row></sheetData></worksheet>`,
  'xl/worksheets/sheet4.xml': `<worksheet><sheetData><row r="1">${cell('A1', 'Cliente')}${cell('B1', 'Pendência/Documento')}${cell('C1', 'Quem deve fornecer')}</row><row r="2">${cell('A2', 'Álfa &amp; Cia')}${cell('B2', 'Procuração assinada')}${cell('C2', 'Cliente')}</row></sheetData></worksheet>`
});

test('tabela: separadores, aspas e quebra de linha dentro da célula', () => {
  same(readTable('\uFEFFa;b\r\n"x;1";"diz ""oi"""\r\n;;\r\n'), [['a', 'b'], ['x;1', 'diz "oi"'], ['', '', '']]);
  same(readTable('a\tb\n"linha 1\nlinha 2"\tz'), [['a', 'b'], ['linha 1\nlinha 2', 'z']]);
});
test('datas: formatos usados no escritório, sem adivinhar o ano', () => {
  for (const v of ['5/2/2027 10:00', '05/02/27', '05-02-2027', '05.02.2027', '2027-02-05T10:00', '5/fev/2027', '5 de fevereiro de 2027', '46423']) assert.equal(importDate(v), '2027-02-05', v);
  for (const v of ['30/02/2027', 'a definir', '5-fev', '', '123', '99999']) assert.equal(importDate(v), null, v);
});
test('Excel: lê as abas, o texto formatado e as datas', async () => {
  const sheets = await readSpreadsheet(WORKBOOK.buffer.slice(WORKBOOK.byteOffset, WORKBOOK.byteOffset + WORKBOOK.length), 'x.xlsx');
  same(sheets.map(s => s.name), ['Painel', 'Processos', 'Prazos_Audiencias', 'Pendencias_Docs']);
  same(sheets[1].rows[3], ['1', 'Álfa & Cia', A, 'Inventário', '05/02/2027']); same(sheets[2].rows[1][3], '05/02/2027 08:45');
  const p = planImport(sheets, { today: '2026-12-30' });
  same([p.newClients.length, p.rows.map(r => [r.state, r.process.number, r.process.area, r.process.nextDeadline]), p.past], [1, [['novo', A, 'Família e sucessões', '2027-02-05']], 1]);
  same(p.jobs.map(j => [j.kind, j.task.title, j.task.dueDate, j.ref?.key || '']), [['events', 'Audiência, às 08:45', '2027-02-05', 'novo-0'], ['missing', 'Pendência: Procuração assinada, com Cliente (Álfa & Cia)', '', '']]);
  same(p.used[0], { name: 'Processos', read: ['Cliente', 'Nº Processo/Assunto', 'Área', 'Prazo Fatal'], skipped: ['ID'] });
});
test('arquivo errado: a mensagem diz o que fazer', async () => {
  const bytes = (...b) => new Uint8Array(b).buffer, text = s => new TextEncoder().encode(s).buffer;
  for (const [input, expected] of [[bytes(), /vazio/], [bytes(0xd0, 0xcf, 0x11, 0xe0), /\.xls/], [text('%PDF-1.7'), /PDF/], [text('<!doctype html><p>'), /página da internet/], [WORKBOOK.slice(0, 300).buffer, /incompleto/], [xlsx({ 'word/document.xml': '<x/>' }).buffer, /não é uma planilha/]]) await assert.rejects(readSpreadsheet(input), expected);
  same(await readSpreadsheet(Uint8Array.from([0x43, 0x6c, 0x69, 0x3b, 0xc1]).buffer, 'antigo.csv'), [{ name: 'antigo', rows: [['Cli', 'Á']] }]);
});
test('importação: separa novo, existente e recusado', () => {
  const p = plan(`Cliente\tNº Processo/Assunto\tÁrea\tParte Contrária\tPrazo Fatal\nÁlfa Ltda\t${A}\tTRABALHISTA\tZé\t05/02/2027\nalfa ltda\t${B}\tCível\tZé\tlogo\nBeta\t0000001-99.2024.8.16.0030\t\t\t\n\t${A}\t\t\t\nExistente\t${A}\t\t\t`, { clients: [{ id: 'c1', name: 'Existente' }], processes: [] });
  same(p.newClients.map(c => c.client.name), ['Álfa Ltda', 'Beta']);
  same(p.rows.map(r => r.state), ['novo', 'novo', 'fora', 'fora', 'existe']);
  same([p.rows[0].process.area, p.rows[0].process.nextDeadline, p.rows[0].label], ['Trabalhista', '2027-02-05', 'Álfa Ltda x Zé']);
  assert.match(p.rows[1].warn, /não lido/);
});
test('importação: colunas com outro nome, vencimento, número antigo e coluna trocada', () => {
  const p = plan('Clientes;Autos;Vencimento;Valor\nBeta;1234/2009;10/03/27;5\nCível;Gama;;\n');
  same([p.rows[0].process.nextDeadline, p.rows[0].process.number, p.rows[0].process.title], ['2027-03-10', '1234/2009', 'Beta, 1234/2009']);
  assert.match(p.rows[0].warn, /padrão do CNJ/); same([p.rows[1].state, p.newClients.length, p.used[0].skipped], ['fora', 1, ['Valor']]); assert.match(p.rows[1].why, /não é nome de cliente/);
});
test('importação: sem a coluna Cliente, diz o que achou', () => {
  assert.throws(() => plan('x\ty\n1\t2'), /A primeira linha tem: x, y/); assert.throws(() => plan(''), /não tem linhas/); assert.throws(() => planImport([{ name: 'Um', rows: [] }, { name: 'Dois', rows: [] }]), /Um, Dois/);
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
