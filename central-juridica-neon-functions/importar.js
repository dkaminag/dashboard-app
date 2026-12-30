// Leitura de planilha colada ou em CSV e agenda em .ics. Funções puras, anexadas ao app.js por build.mjs.
const plain = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

function cnjCheck(value) {
  const d = onlyDigits(value);
  return d.length === 20 && BigInt(d.slice(0, 7) + d.slice(9) + d.slice(7, 9)) % 97n === 1n;
}
const cnjFormat = value => onlyDigits(value).replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/, '$1-$2.$3.$4.$5.$6');

// Aceita tabulação (colar do Google Planilhas), ponto e vírgula ou vírgula, com campos entre aspas.
function readTable(text) {
  const s = String(text).replace(/^\uFEFF/, ''), head = s.split(/\r?\n/, 1)[0];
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
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(Boolean));
}

const IMPORT_COLUMNS = {
  client: ['cliente', 'nome', 'nome do cliente'], number: ['n processo assunto', 'n processo', 'processo', 'numero do processo', 'numero', 'no processo'],
  title: ['titulo', 'assunto'], area: ['area'], opponent: ['parte contraria', 'reu', 'adverso'], court: ['tribunal orgao', 'tribunal'], unit: ['vara unidade', 'vara'],
  owner: ['responsavel', 'advogado'], status: ['status', 'situacao'], risk: ['risco'], nextAction: ['proxima acao', 'proxima providencia'], deadline: ['prazo fatal', 'proximo prazo', 'prazo'],
  email: ['e mail', 'email'], phone: ['telefone', 'celular', 'whatsapp'], contact: ['contato'], type: ['tipo de pessoa']
};

function importDate(value) {
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(value), iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const p = br ? [br[3], br[2], br[1]] : iso ? iso.slice(1) : null;
  if (!p) return null;
  const day = p.map((x, i) => x.padStart(i ? 2 : 4, '0')).join('-'), d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(day) ? day : null;
}

// Diz o que é novo, o que já existe e o que ficou de fora, sem gravar nada.
function planImport(text, { clients = [], processes = [] } = {}) {
  const [head, ...body] = readTable(text);
  if (!head) throw new Error('Cole a planilha com a linha de títulos.');
  const names = head.map(plain), at = {};
  for (const [key, options] of Object.entries(IMPORT_COLUMNS)) { const i = options.map(o => names.indexOf(o)).find(n => n >= 0); if (i !== undefined) at[key] = i; }
  if (at.client === undefined) throw new Error('Não achei a coluna "Cliente" na primeira linha.');
  if (!body.length) throw new Error('Só veio a linha de títulos. Copie também as linhas de baixo.');
  if (body.length > 500) throw new Error('Importe no máximo 500 linhas por vez.');
  const known = new Map(clients.map(c => [plain(c.name), c.id])), fresh = new Map(), out = [];
  const seen = new Set(processes.flatMap(p => [onlyDigits(p.number).length === 20 ? onlyDigits(p.number) : '', `${p.clientId}|${plain(p.title)}`]).filter(Boolean));
  const pick = (options, value, fallback) => options.find(o => plain(o) === plain(value)) || fallback;
  body.forEach((r, i) => {
    const v = key => at[key] === undefined ? '' : r[at[key]] || '', line = i + 2, name = v('client').slice(0, 160), key = plain(name);
    if (key.length < 2) return out.push({ line, state: 'fora', why: 'sem cliente', label: v('number') || '—' });
    if (!known.has(key) && !fresh.has(key)) fresh.set(key, { name, type: /fisica/.test(plain(v('type'))) ? 'Pessoa física' : 'Empresa', email: v('email'), phone: v('phone'), contact: v('contact'), status: 'Ativo' });
    const raw = v('number'), subject = v('title');
    if (!raw && !subject) return;
    const digits = onlyDigits(raw), isCnj = cnjCheck(raw);
    if (digits.length === 20 && !isCnj) return out.push({ line, state: 'fora', why: 'número do processo com dígito errado', label: raw });
    const opponent = v('opponent'), title = (subject || (isCnj ? (opponent ? `${name} x ${opponent}` : `${name} · ${cnjFormat(raw)}`) : raw)).slice(0, 200);
    const ids = [isCnj ? digits : '', `${known.get(key) || key}|${plain(title)}`].filter(Boolean);
    // Com número CNJ, só o número decide: dois processos podem ter as mesmas partes.
    if (seen.has(ids[0])) return out.push({ line, state: 'existe', label: title });
    ids.forEach(x => seen.add(x));
    if (title.length < 3) return out.push({ line, state: 'fora', why: 'sem título', label: title });
    const nextDeadline = importDate(v('deadline'));
    out.push({ line, state: 'novo', label: title, clientKey: key, warn: v('deadline') && !nextDeadline ? `prazo "${v('deadline')}" não lido` : '', process: {
      title, number: isCnj ? cnjFormat(raw) : '', area: pick(['Trabalhista', 'Cível', 'Consumidor', 'Empresarial', 'Preventivo'], v('area'), 'Cível'),
      risk: pick(['Baixo', 'Médio-baixo', 'Médio', 'Médio-alto', 'Alto'], v('risk'), 'Médio'), stage: v('status').slice(0, 100), owner: v('owner'), nextAction: v('nextAction'), nextDeadline: nextDeadline || '',
      facts: ['Importado de planilha.', opponent && `Parte contrária: ${opponent}`, v('court') && `Tribunal: ${v('court')}`, v('unit') && `Vara: ${v('unit')}`].filter(Boolean).join('\n')
    } });
  });
  return { newClients: [...fresh].map(([key, client]) => ({ key, client })), known, rows: out };
}

// Prazos como compromissos de dia inteiro, com alertas 3 dias e 1 dia antes. O mesmo UID atualiza o compromisso ao importar de novo.
function calendarFile(items, stamp = new Date()) {
  const text = v => String(v || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const fold = line => { const out = []; let part = '', size = 0; for (const ch of line) { const n = new TextEncoder().encode(ch).length; if (size + n > 73) { out.push(part); part = ' '; size = 1; } part += ch; size += n; } return [...out, part].join('\r\n'); };
  const day = v => v.replace(/-/g, ''), next = v => day(new Date(Date.parse(`${v}T00:00:00Z`) + 86400000).toISOString().slice(0, 10));
  const now = stamp.toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Brito e Peovezan//Central Juridica//PT', 'CALSCALE:GREGORIAN', ...items.flatMap(x => ['BEGIN:VEVENT', `UID:${x.id}@central-juridica`, `DTSTAMP:${now}`, `DTSTART;VALUE=DATE:${day(x.date)}`, `DTEND;VALUE=DATE:${next(x.date)}`, `SUMMARY:${text(x.title)}`, `DESCRIPTION:${text(x.note)}`, 'TRANSP:TRANSPARENT',
    ...['-P3D', '-P1D'].flatMap(t => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text(x.title)}`, `TRIGGER:${t}`, 'END:VALARM']), 'END:VEVENT']), 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
