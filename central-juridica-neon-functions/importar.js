// O que entra de uma planilha (planilha.js) e agenda em .ics. Funções puras, anexadas ao app.js por build.mjs.
const plain = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

function cnjCheck(value) {
  const d = onlyDigits(value);
  return d.length === 20 && BigInt(d.slice(0, 7) + d.slice(9) + d.slice(7, 9)) % 97n === 1n;
}
const cnjFormat = value => onlyDigits(value).replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/, '$1-$2.$3.$4.$5.$6');

const AREAS = ['Trabalhista', 'Cível', 'Consumidor', 'Família e sucessões', 'Previdenciário', 'Empresarial', 'Criminal', 'Administrativo e tributário', 'Preventivo', 'Outra'];
const AREA_HINTS = [[/trabalh/, 'Trabalhista'], [/famil|sucess|divorc|inventar|aliment/, 'Família e sucessões'], [/previd|inss|bpc|aposent/, 'Previdenciário'], [/consum/, 'Consumidor'], [/empres|societ|contrat/, 'Empresarial'], [/crim|penal/, 'Criminal'], [/admin|tribut|fazenda|fiscal/, 'Administrativo e tributário'], [/prevent|consultiv/, 'Preventivo'], [/civel|civil|cobran|execu/, 'Cível']];
const guessArea = value => { const v = plain(value); return AREAS.find(a => plain(a) === v) || AREA_HINTS.find(([re]) => re.test(v))?.[1] || (v ? 'Outra' : 'Cível'); };

const IMPORT_COLUMNS = {
  client: ['cliente', 'nome do cliente', 'nome completo', 'razao social', 'contratante', 'nome', 'autor', 'reclamante', 'requerente'],
  number: ['n processo assunto', 'n processo', 'no processo', 'numero do processo', 'numero processo', 'n do processo', 'numero cnj', 'cnj', 'autos', 'n dos autos', 'processo', 'numero'],
  title: ['titulo', 'assunto', 'tema assunto', 'caso'], area: ['area', 'area do direito'], opponent: ['parte contraria', 'reu', 'reclamada', 'reclamado', 'requerido', 'adverso', 'parte adversa'], court: ['tribunal orgao', 'tribunal'], unit: ['vara unidade', 'vara', 'orgao julgador'],
  owner: ['responsavel', 'advogado', 'advogada'], status: ['status', 'situacao'], risk: ['risco'], nextAction: ['proxima acao', 'proxima providencia', 'providencia recomendada'], deadline: ['prazo fatal', 'proximo prazo', 'prazo'],
  email: ['e mail', 'email'], phone: ['telefone', 'celular', 'whatsapp', 'fone'], contact: ['contato'], type: ['tipo de pessoa'], notes: ['observacoes', 'observacao', 'anotacoes'], link: ['link pasta', 'pasta', 'link'],
  dueAt: ['data hora limite', 'data limite', 'data do compromisso', 'vencimento', 'data e hora'], event: ['tipo de compromisso', 'compromisso', 'evento'], detail: ['descricao', 'tarefa'],
  missing: ['pendencia documento', 'documento pendente', 'pendencia'], from: ['quem deve fornecer', 'fornecedor'], followUp: ['proximo follow up', 'proximo contato', 'retorno'], priority: ['prioridade']
};
// O que cada tipo de aba aproveita. A prévia mostra as colunas lidas e as deixadas de lado.
const IMPORT_READS = {
  cases: ['client', 'number', 'title', 'area', 'opponent', 'court', 'unit', 'owner', 'status', 'risk', 'nextAction', 'deadline', 'dueAt', 'email', 'phone', 'contact', 'type', 'notes', 'link'],
  clients: ['client', 'email', 'phone', 'contact', 'type'], events: ['client', 'number', 'dueAt', 'event', 'detail', 'owner', 'status', 'priority'], missing: ['client', 'number', 'missing', 'from', 'followUp', 'owner', 'status', 'priority']
};
const IMPORT_CLOSED = /cumprid|conclu|cancel|encerrad|realizad|resolvid|recebid|arquivad/;

// A linha de títulos pode vir depois de um cabeçalho decorado: procura nas primeiras 15.
function findTable({ name, rows }) {
  let best = null;
  rows.slice(0, 15).forEach((row, line) => {
    const names = row.map(plain), one = names.map(n => n.replace(/(\w{3,})s\b/g, '$1')), at = {};
    for (const [key, options] of Object.entries(IMPORT_COLUMNS)) { const i = options.map(o => { const n = names.indexOf(o); return n >= 0 ? n : one.indexOf(o); }).find(n => n >= 0); if (i !== undefined) at[key] = i; }
    // Uma coluna só vale em lista curta: em tabela larga, "Cliente" sozinho costuma ser o conteúdo de uma célula.
    const score = Object.keys(at).length;
    if (score < 2 && names.filter(Boolean).length > 3) return;
    if (at.client !== undefined && score > (best?.score || 0)) best = { name, at, score, head: row, body: rows.slice(line + 1).map((cells, i) => ({ cells, line: line + i + 2 })).filter(r => r.cells.some(c => String(c || '').trim())) };
  });
  if (!best) return null;
  const { at } = best;
  best.kind = at.missing !== undefined ? 'missing' : at.dueAt !== undefined && (at.event !== undefined || at.detail !== undefined) ? 'events' : at.number !== undefined || at.title !== undefined ? 'cases' : 'clients';
  return best;
}

// Em uma planilha com muitas abas, vale o nome da aba; em um arquivo de uma aba só, vale o que ela tem.
const IMPORT_TABS = { cases: /\b(processos?|carteira|acoes|casos)\b/, clients: /\bclientes?\b/, events: /\b(prazos?|audiencias?|agenda|compromissos?)\b/, missing: /\bpendencias?\b/ };
function pickTables(sheets) {
  const tables = sheets.map(findTable).filter(Boolean);
  if (sheets.length === 1) return tables;
  const byName = tables.filter(t => IMPORT_TABS[t.kind].test(plain(t.name)) || (t.kind === 'cases' && IMPORT_TABS.clients.test(plain(t.name))));
  if (byName.length) return byName.map(t => t.kind === 'cases' && !IMPORT_TABS.cases.test(plain(t.name)) ? { ...t, kind: 'clients' } : t);
  return tables.filter(t => t.kind === 'cases' || t.kind === 'clients').sort((a, b) => b.score - a.score).slice(0, 1);
}

// Data sem ano não é adivinhada: a prévia avisa e a pessoa corrige.
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function importDate(input) {
  const value = String(input ?? '').trim(), br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(value), iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value), named = /^(\d{1,2})\W*(?:de )?([a-zç]{3})[a-zç]*\.?\W*(?:de )?(\d{4}|\d{2})\b/i.exec(value);
  // Número puro é o dia contado pelo Excel, quando a coluna não está formatada como data.
  if (/^\d{5}$/.test(value) && value >= '36526' && value < '73051') return new Date((Number(value) - 25569) * 86400000).toISOString().slice(0, 10);
  const year = y => y.length === 2 ? `20${y}` : y, month = named ? MONTHS.indexOf(plain(named[2])) + 1 : 0;
  const p = iso ? iso.slice(1) : br ? [year(br[3]), br[2], br[1]] : month ? [year(named[3]), String(month), named[1]] : null;
  if (!p) return null;
  const day = p.map((x, i) => x.padStart(i ? 2 : 4, '0')).join('-'), d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(day) ? day : null;
}

// Diz o que é novo, o que já existe e o que ficou de fora, sem gravar nada.
function planImport(sheets, { clients = [], processes = [], tasks = [], today = '' } = {}) {
  const tables = pickTables(sheets);
  if (!tables.length) {
    const seen = sheets.map(s => s.name).filter(Boolean), first = sheets.length === 1 ? (sheets[0].rows.find(r => r.some(Boolean)) || []).filter(Boolean).slice(0, 5).join(', ') : '';
    throw new Error(`Não encontrei a lista de processos. ${sheets.length > 1 ? `Abas do arquivo: ${seen.slice(0, 12).join(', ')}${seen.length > 12 ? '…' : ''}.` : first ? `A primeira linha tem: ${first}.` : 'O arquivo não tem linhas preenchidas.'} Preciso de uma aba com a coluna "Cliente" na linha de títulos.`);
  }
  const known = new Map(clients.map(c => [plain(c.name), c.id])), fresh = new Map(), rows = [], jobs = [], taskKeys = new Set(tasks.map(t => `${plain(t.title)}|${t.dueDate || ''}`));
  const seen = new Set(processes.flatMap(p => [onlyDigits(p.number).length === 20 ? onlyDigits(p.number) : '', `${p.clientId}|${plain(p.title)}`]).filter(Boolean));
  // Compromissos apontam para o processo pelo número ou, sem ele, pelo assunto.
  const refs = new Map(processes.flatMap(p => [[onlyDigits(p.number), { id: p.id }], [plain(p.title), { id: p.id }]]).filter(([k]) => k));
  const pick = (options, value, fallback) => options.find(o => plain(o) === plain(value)) || fallback;
  const reader = (t, r) => key => t.at[key] === undefined ? '' : String(r.cells[t.at[key]] || '').trim();
  const client = v => {
    const name = v('client').slice(0, 160), key = plain(name);
    if (key.length < 2 || !/[a-z]/.test(key) || AREAS.some(a => plain(a) === key)) return null;
    const data = { name, type: /fisica/.test(plain(v('type'))) ? 'Pessoa física' : 'Empresa', email: v('email'), phone: v('phone'), contact: v('contact'), status: 'Ativo' };
    if (!known.has(key)) { const old = fresh.get(key); fresh.set(key, old ? { ...old, email: old.email || data.email, phone: old.phone || data.phone, contact: old.contact || data.contact } : data); }
    return { key, name };
  };
  const by = kind => tables.filter(t => t.kind === kind);

  for (const t of by('cases')) for (const r of t.body) {
    const v = reader(t, r), who = client(v), line = r.line;
    if (!who) { rows.push({ line, sheet: t.name, state: 'fora', why: v('client') ? `"${v('client').slice(0, 60)}" não é nome de cliente` : 'sem cliente', label: v('number') || v('title') || '—' }); continue; }
    const raw = v('number'), subject = v('title');
    if (!raw && !subject) continue;
    const digits = onlyDigits(raw), isCnj = cnjCheck(raw);
    if (digits.length === 20 && !isCnj) { rows.push({ line, sheet: t.name, state: 'fora', why: 'número do processo com dígito errado', label: raw }); continue; }
    // Número antigo ou incompleto fica guardado como está, com aviso, e não vira título do processo.
    const other = !isCnj && /^[\d./\s-]{5,}$/.test(raw), opponent = v('opponent'), title = (subject || (isCnj || other ? (opponent ? `${who.name} x ${opponent}` : `${who.name}, ${isCnj ? cnjFormat(raw) : raw}`) : raw)).slice(0, 200);
    const ids = [isCnj ? digits : '', `${known.get(who.key) || who.key}|${plain(title)}`].filter(Boolean);
    // Com número CNJ, só o número decide: dois processos podem ter as mesmas partes.
    if (seen.has(ids[0])) { rows.push({ line, sheet: t.name, state: 'existe', label: title }); continue; }
    ids.forEach(x => seen.add(x));
    if (title.length < 3) { rows.push({ line, sheet: t.name, state: 'fora', why: 'sem título', label: title }); continue; }
    const limit = v('deadline') || v('dueAt'), nextDeadline = importDate(limit), key = `novo-${rows.length}`;
    [isCnj ? digits : plain(raw), plain(title)].filter(Boolean).forEach(k => { if (!refs.has(k)) refs.set(k, { key }); });
    rows.push({ line, sheet: t.name, state: 'novo', key, label: title, clientKey: who.key, warn: [other && `número ${raw} fora do padrão do CNJ`, limit && !nextDeadline && `prazo "${limit}" não lido`].filter(Boolean).join('; '), process: {
      title, number: isCnj ? cnjFormat(raw) : other ? raw.slice(0, 60) : '', area: guessArea(v('area')), risk: pick(['Baixo', 'Médio-baixo', 'Médio', 'Médio-alto', 'Alto'], v('risk'), 'Médio'), stage: v('status').slice(0, 100), owner: v('owner'), nextAction: v('nextAction').slice(0, 500), nextDeadline: nextDeadline || '',
      facts: ['Importado de planilha.', opponent && `Parte contrária: ${opponent}`, v('court') && `Tribunal: ${v('court')}`, v('unit') && `Vara: ${v('unit')}`, v('link') && `Pasta: ${v('link')}`, v('notes')].filter(Boolean).join('\n').slice(0, 8000)
    } });
  }
  for (const t of by('clients')) for (const r of t.body) client(reader(t, r));

  let past = 0;
  const job = (t, r, build) => {
    const v = reader(t, r);
    if (IMPORT_CLOSED.test(plain(v('status')))) return;
    const task = build(v);
    if (!task) return;
    const raw = v('number'), ref = refs.get(cnjCheck(raw) ? onlyDigits(raw) : plain(raw)) || null, name = v('client');
    let title = task.title.replace(/\s+/g, ' ').trim();
    if (!ref && name && !plain(title).includes(plain(name))) title += ` (${name})`;
    title = title.slice(0, 220);
    const key = `${plain(title)}|${task.dueDate || ''}`;
    if (title.length < 3 || taskKeys.has(key)) return;
    taskKeys.add(key);
    jobs.push({ kind: t.kind, sheet: t.name, line: r.line, label: title, ref, task: { title, dueDate: task.dueDate || '', priority: pick(['Baixa', 'Média', 'Alta', 'Crítica'], v('priority'), task.priority), owner: v('owner') } });
  };
  for (const t of by('events')) for (const r of t.body) job(t, r, v => {
    const dueDate = importDate(v('dueAt')), hour = /\b(\d{1,2}):(\d{2})/.exec(v('dueAt'));
    if (!dueDate) return null;
    if (today && dueDate < today) { past += 1; return null; }
    const event = v('event'), detail = v('detail');
    const title = !detail ? event || 'Compromisso' : event && !plain(detail).startsWith(plain(event)) ? `${event}: ${detail}` : detail;
    return { title: `${title}${hour && hour[0] !== '0:00' && hour[0] !== '00:00' ? `, às ${hour[1].padStart(2, '0')}:${hour[2]}` : ''}`, dueDate, priority: 'Alta' };
  });
  for (const t of by('missing')) for (const r of t.body) job(t, r, v => {
    const item = v('missing'), due = importDate(v('followUp'));
    return item ? { title: `Pendência: ${item}${v('from') ? `, com ${v('from')}` : ''}`, dueDate: due && (!today || due >= today) ? due : '', priority: 'Média' } : null;
  });
  const total = fresh.size + rows.filter(r => r.state === 'novo').length + jobs.length;
  if (total > 800) throw new Error(`São ${total} itens novos. Importe no máximo 800 por vez.`);
  return { newClients: [...fresh].map(([key, c]) => ({ key, client: c })), known, rows, jobs, past, used: tables.map(t => { const read = new Set(IMPORT_READS[t.kind].map(k => t.at[k]).filter(i => i !== undefined)), names = on => t.head.filter((h, i) => String(h || '').trim() && read.has(i) === on); return { name: t.name, read: names(true), skipped: names(false) }; }) };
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
