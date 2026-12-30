// Leitura de Excel (.xlsx), CSV ou texto colado, no próprio navegador e sem biblioteca. Funções puras, anexadas ao app.js por build.mjs.
const SHEET_LIMIT = 60 * 1024 * 1024;
const xmlAttr = (tag, name) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
const xmlText = s => String(s || '').replace(/\r\n?/g, '\n').replace(/_x000D_/g, '').replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (m, hex, dec, name) => name ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name.toLowerCase()] : String.fromCodePoint(parseInt(hex || dec, hex ? 16 : 10)));
const xmlRuns = xml => [...String(xml || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => xmlText(m[1])).join('');

function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = new Map(), broken = () => new Error('O arquivo está incompleto ou danificado. Baixe a planilha de novo.');
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw broken();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n -= 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw broken();
    const [name, extra, comment] = [28, 30, 32].map(o => view.getUint16(at + o, true));
    files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), full: view.getUint32(at + 24, true), start: view.getUint32(at + 42, true) });
    at += 46 + name + extra + comment;
  }
  return async path => {
    const f = files.get(path);
    if (!f) return '';
    if (f.full > SHEET_LIMIT) throw new Error('A planilha tem uma aba grande demais. Apague as linhas vazias do fim ou envie só a aba Processos em CSV.');
    const from = f.start + 30 + view.getUint16(f.start + 26, true) + view.getUint16(f.start + 28, true), data = bytes.slice(from, from + f.size);
    if (f.method === 0) return new TextDecoder().decode(data);
    if (f.method !== 8) throw broken();
    if (typeof DecompressionStream === 'undefined') throw new Error('Este navegador não abre Excel. Atualize-o ou envie a aba em CSV.');
    try { return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); } catch { throw broken(); }
  };
}

// O Excel guarda data como número de dias; o estilo da célula é que diz se é data.
function excelDate(value, from1904) {
  const d = new Date(Math.round((value + (from1904 ? 1462 : 0) - 25569) * 1440) * 60000), p = n => String(n).padStart(2, '0');
  if (Number.isNaN(d.getTime())) return String(value);
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}${value % 1 ? ` ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` : ''}`;
}

function sheetRows(xml, { shared, dates, from1904 }) {
  const rows = [];
  for (const [, attrs, body] of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row = []; let next = 0;
    for (const [, cell, inner] of (body || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const letters = /^[A-Z]+/.exec(xmlAttr(cell, 'r'))?.[0], col = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : next;
      next = col + 1;
      if (!inner || col > 500) continue;
      const type = xmlAttr(cell, 't'), raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      const text = type === 's' ? shared[Number(raw)] ?? '' : type === 'inlineStr' ? xmlRuns(inner) : type === 'b' ? (raw === '1' ? 'Sim' : 'Não') : type === 'e' ? '' : raw === undefined ? '' : type === 'str' || !Number.isFinite(Number(raw)) ? xmlText(raw) : dates[Number(xmlAttr(cell, 's') || 0)] ? excelDate(Number(raw), from1904) : String(Number(raw));
      if (text) row[col] = text.trim();
    }
    const line = Number(xmlAttr(attrs, 'r')) || rows.length + 1;
    if (row.some(Boolean)) rows[line - 1] = Array.from(row, v => v || '');
  }
  return Array.from(rows, r => r || []);
}

async function readXlsx(bytes) {
  const file = unzip(bytes), book = await file('xl/workbook.xml');
  if (!book) throw new Error('Este arquivo não é uma planilha do Excel (.xlsx).');
  const styles = await file('xl/styles.xml'), formats = new Map([...styles.matchAll(/<numFmt\b[^>]*>/g)].map(([t]) => [xmlAttr(t, 'numFmtId'), xmlText(xmlAttr(t, 'formatCode'))]));
  const isDate = id => { const n = Number(id), code = formats.get(id); return code === undefined ? (n >= 14 && n <= 22) || (n >= 45 && n <= 47) : /[dmyhs]/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '')) && !/general/i.test(code); };
  const dates = [...(/<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] || '').matchAll(/<xf\b[^>]*>/g)].map(([t]) => isDate(xmlAttr(t, 'numFmtId')));
  const shared = [...(await file('xl/sharedStrings.xml')).matchAll(/<si\s*\/>|<si>([\s\S]*?)<\/si>/g)].map(m => xmlRuns(m[1]));
  const targets = new Map([...(await file('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b[^>]*>/g)].map(([t]) => [xmlAttr(t, 'Id'), xmlAttr(t, 'Target')]));
  const options = { shared, dates, from1904: /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(book) }, sheets = [];
  for (const [tag] of book.matchAll(/<sheet\b[^>]*>/g)) {
    const target = targets.get(/\s\w+:id="([^"]+)"/.exec(tag)?.[1]) || '';
    sheets.push({ name: xmlText(xmlAttr(tag, 'name')), rows: sheetRows(await file(target.startsWith('/') ? target.slice(1) : `xl/${target}`), options) });
  }
  return sheets;
}

// Aceita tabulação (colar do Google Planilhas), ponto e vírgula ou vírgula, com campos entre aspas.
function readTable(text) {
  const s = String(text).replace(/^\uFEFF/, ''), head = s.split(/\r?\n/).find(l => l.trim()) || '';
  const sep = ['\t', ';', ','].map(c => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; } else cell += c; continue; }
    if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim()));
}

// O tipo sai do conteúdo, não do nome do arquivo.
async function readSpreadsheet(input, name = '') {
  if (typeof input === 'string') return [{ name: 'Texto colado', rows: readTable(input) }];
  const bytes = new Uint8Array(input), starts = (...sign) => sign.every((b, i) => bytes[i] === b);
  if (!bytes.length) throw new Error('O arquivo está vazio.');
  if (starts(0x50, 0x4b)) return readXlsx(bytes);
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new Error('Este Excel é do formato antigo (.xls) ou tem senha. Abra-o, salve como .xlsx sem senha e envie de novo.');
  if (starts(0x25, 0x50, 0x44, 0x46)) throw new Error('Isto é um PDF. Envie a planilha em Excel (.xlsx) ou CSV.');
  let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
  if (/^\s*<(!doctype|html|\?xml)/i.test(text)) throw new Error('Este arquivo é uma página da internet, não a planilha. No Google Planilhas, use Arquivo › Fazer download › Microsoft Excel.');
  return [{ name: name.replace(/\.\w+$/, '') || 'Planilha', rows: readTable(text) }];
}
