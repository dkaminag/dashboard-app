// Regras da tela "Rotina", sem acesso a tela nem a rede: leitura de publicação, parcelas, fichas de perícia e avisos.
// A leitura é por regra, não por IA: só encontra o que está escrito e mostra ao advogado de onde tirou.
const NUMBER_WORDS = { dois: 2, tres: 3, cinco: 5, oito: 8, dez: 10, quinze: 15, vinte: 20, trinta: 30, sessenta: 60 };
const NOTICE_PREFIX = 'Aviso ao cliente - ', EXAM_PREFIX = 'Controle de perícia - ';
const EXAM_FIELDS = { kind: 'Tipo', expert: 'Perito', assistant: 'Assistente técnico', date: 'Data do exame', time: 'Horário', place: 'Local', questionsDue: 'Prazo para quesitos e assistente', reportDue: 'Prazo para falar sobre o laudo', status: 'Situação', notes: 'Observações' };
const EXAM_KINDS = ['Médica', 'Insalubridade ou periculosidade', 'Engenharia', 'Contábil', 'Grafotécnica', 'Outra'];
const EXAM_STATUSES = ['Aguardando data', 'Agendada', 'Realizada, sem laudo', 'Laudo entregue', 'Encerrada', 'Cancelada'];
const EXAM_CLOSED = ['Encerrada', 'Cancelada'];
const EXAM_TASKS = { date: 'dia do exame', questionsDue: 'quesitos e assistente técnico', reportDue: 'falar sobre o laudo' };

const plainText = text => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ');
const isoShift = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

function brToIso(d, m, y) {
  const iso = `${y}-${m}-${d}`, parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
}

const PUBLICATION_TASKS = [
  [/especifi\w+ (de |das |as |os |quais )?(as )?provas|provas que pretende/, 'Definir as provas a produzir'],
  [/\bperit[oa]s?\b|\bpericia/, 'Cuidar da perícia: quesitos, assistente técnico e data'],
  [/audiencia/, 'Anotar a audiência e avisar cliente e testemunhas'],
  [/contestacao|impugnacao|replica/, 'Separar documentos para rebater a outra parte'],
  [/julgo |sentenca|acordao|embargos de declaracao/, 'Decidir com o cliente sobre recurso'],
  [/custas|preparo|recolh/, 'Conferir custas e guias'],
  [/emend(ar|a) |emende/, 'Reunir o que falta para emendar a inicial'],
  [/junt(ar|e|ada) .{0,60}document/, 'Pedir ao cliente os documentos indicados']
];

// known: número e data já vieram do DJEN, então não há o que avisar sobre eles.
function readPublication(text, known = false) {
  const t = plainText(text), numbers = [], deadlines = [], notes = [];
  for (const m of t.matchAll(/(?<!\d)(\d{7})-?(\d{2})\.?(\d{4})\.?(\d)\.?(\d{2})\.?(\d{4})(?!\d)/g)) {
    const number = `${m[1]}-${m[2]}.${m[3]}.${m[4]}.${m[5]}.${m[6]}`;
    if (!numbers.includes(number)) numbers.push(number);
  }
  const dateAfter = re => { const m = re.exec(t); return m && brToIso(m[1], m[2], m[3]); };
  const available = dateAfter(/disponibiliza\w*[^0-9]{0,40}(\d{2})[/.-](\d{2})[/.-](\d{4})/);
  const published = dateAfter(/(?:data d[ae] publicacao|publicad[oa] (?:em|no)|publicacao(?: em)?:?)[^0-9]{0,20}(\d{2})[/.-](\d{2})[/.-](\d{4})/);
  const pattern = new RegExp(`\\b(\\d{1,3}|${Object.keys(NUMBER_WORDS).join('|')})\\b ?(?:\\([^)]{0,40}\\) ?)?(dias?|horas?|mes(?:es)?)\\b(?: (uteis|corridos))?`, 'g');
  for (const m of t.matchAll(pattern)) {
    const value = Number(m[1]) || NUMBER_WORDS[m[1]], before = t.slice(Math.max(0, m.index - 45), m.index).split(/[.;]\s/).at(-1);
    if (!value) continue;
    const unit = m[2].startsWith('dia') ? (m[3] === 'corridos' ? 'dias corridos' : 'dias úteis') : m[2].startsWith('hora') ? 'horas' : 'meses';
    const item = { value, unit, strong: /prazo/.test(before), excerpt: t.slice(Math.max(0, m.index - 45), m.index + m[0].length + 45).trim() };
    if (!deadlines.some(d => d.value === value && d.unit === unit && d.strong === item.strong)) deadlines.push(item);
  }
  const strong = deadlines.filter(d => d.strong), distinct = [...new Set(strong.map(d => `${d.value} ${d.unit}`))];
  const chosen = distinct.length === 1 && strong[0].unit === 'dias úteis' ? strong[0].value : null;
  if (!known && !numbers.length) notes.push('O texto não traz número de processo no padrão do CNJ.');
  if (!known && numbers.length > 1) notes.push(`Há ${numbers.length} números de processo no texto. Usei o primeiro.`);
  if (!known && !available && !published) notes.push('O texto não diz a data de disponibilização. Preencha com a data que aparece no diário.');
  if (distinct.length > 1) notes.push('Há mais de um prazo no texto. Escolha o que vale para o seu cliente.');
  else if (strong.length && strong[0].unit !== 'dias úteis') notes.push(`O prazo está em ${strong[0].unit}. A Central não conta esse tipo: preencha a data-limite à mão.`);
  else if (!strong.length) notes.push(/prazo legal/.test(t) ? 'O texto fala em "prazo legal", sem dizer quantos dias. Informe os dias.' : 'Não encontrei um prazo escrito com número de dias. Informe os dias, se houver.');
  if (/\bem dobro\b|defensoria publica|fazenda publica|litiscons/.test(t)) notes.push('O texto cita dobro, Defensoria, Fazenda ou litisconsórcio. Confira se o seu cliente tem prazo em dobro.');
  if (/\bpenal\b|criminal|\bcrime\b|reu preso/.test(t)) notes.push('Parece matéria penal, em que o prazo corre em dias corridos. Não use a contagem daqui.');
  if (/audiencia/.test(t)) notes.push('O texto fala em audiência. Confira dia, hora e local.');
  return { numbers, available, published, deadlines, days: chosen, notes, tasks: PUBLICATION_TASKS.filter(([re]) => re.test(t)).map(([, title]) => title) };
}

// Tribunal pelo número do CNJ, só para os calendários que a Central conhece.
const courtFromNumber = number => ({ '8.16': 'TJPR', '5.09': 'TRT9' })[/^\d{7}-\d{2}\.\d{4}\.(\d\.\d{2})\./.exec(number || '')?.[1]] || '';
const sameNumber = (a, b) => { const digits = v => String(v || '').replace(/\D/g, ''); return digits(a).length === 20 && digits(a) === digits(b); };

// A data de publicação já é o dia útil seguinte à disponibilização; recuar um dia devolve o mesmo resultado.
function publicationDeadline({ dateKind, dateValue, days, double, court }) {
  const from = dateKind === 'published' ? isoShift(dateValue, -1) : dateValue, total = days * (double ? 2 : 1);
  const result = prazoSuggest(from, total, court);
  if (dateKind === 'published' && result.published !== dateValue) throw new Error('A data de publicação não cai em dia útil. Confira.');
  const counted = Array.from({ length: total }, (_, i) => prazoCount(from, i + 1, new Set()).end);
  return { ...result, total, counted, target: counted[Math.max(0, total - 3)] };
}

function deadlineMonths(from, r) {
  const counted = new Set(r.counted), months = [];
  for (let day = `${from.slice(0, 7)}-01`; day <= r.end;) {
    const key = day.slice(0, 7), cells = Array(new Date(`${day}T00:00:00Z`).getUTCDay()).fill(null);
    for (; day.slice(0, 7) === key; day = isoShift(day, 1)) cells.push({ day: Number(day.slice(8)), kind: day === r.end ? 'end' : counted.has(day) ? 'on' : day === r.published ? 'start' : '' });
    while (cells.length % 7) cells.push(null);
    months.push({ key, weeks: Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7)) });
  }
  return months;
}

function splitFee({ total, count, first }) {
  const cents = Math.round(total * 100);
  if (!(cents > 0) || !Number.isInteger(count) || count < 1 || count > 60 || cents < count) throw new Error('Informe um valor e de 1 a 60 parcelas.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(first)) throw new Error('Informe o primeiro vencimento.');
  const base = Math.floor(cents / count), rest = cents - base * count, [y, m, d] = first.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const last = new Date(Date.UTC(y, m + i, 0)).getUTCDate();
    return { number: i + 1, amount: (base + (i < rest ? 1 : 0)) / 100, dueDate: new Date(Date.UTC(y, m - 1 + i, Math.min(d, last))).toISOString().slice(0, 10) };
  });
}

function overdueByClient(entries, today) {
  const groups = new Map();
  for (const e of entries) {
    if (e.direction !== 'Receita' || !e.category.startsWith('Honorários') || ['Recebido', 'Cancelado'].includes(e.status) || !e.dueDate || e.dueDate >= today) continue;
    if (!groups.has(e.clientId)) groups.set(e.clientId, []);
    groups.get(e.clientId).push(e);
  }
  return [...groups].map(([clientId, list]) => {
    list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return { clientId, entries: list, total: Math.round(list.reduce((n, e) => n + Number(e.amount) * 100, 0)) / 100, days: daysBetween(list[0].dueDate, today) };
  }).sort((a, b) => b.days - a.days);
}

const oneLine = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
const examText = (exam, savedAt) => [`Ficha salva em ${savedAt}`, ...Object.entries(EXAM_FIELDS).map(([key, label]) => `${label}: ${oneLine(exam[key])}`)].join('\n');
function parseExam(text) {
  const lines = String(text).split('\n');
  return Object.fromEntries(Object.entries(EXAM_FIELDS).map(([key, label]) => [key, (lines.find(l => l.startsWith(`${label}: `)) || '').slice(label.length + 2).trim()]));
}
// Cada alteração grava uma nova versão com o mesmo nome; vale a mais recente.
function latestExams(documents) {
  const latest = new Map();
  for (const d of documents) {
    if (!d.name.startsWith(EXAM_PREFIX)) continue;
    const key = `${d.processId}|${d.name}`, old = latest.get(key);
    if (!old || String(d.createdAt) > String(old.createdAt)) latest.set(key, d);
  }
  return [...latest.values()];
}
const examTaskTitle = (kind, field) => `Perícia (${kind}): ${EXAM_TASKS[field]}`;

function silentClients({ clients, processes, documents, today, dayOf }) {
  const notices = documents.filter(d => d.name.startsWith(NOTICE_PREFIX) && !d.name.startsWith(`${NOTICE_PREFIX}cobrança`)); // cobrar não é dar notícia
  return clients.filter(c => c.status !== 'Inativo').map(client => {
    const all = processes.filter(p => p.clientId === client.id), active = all.filter(p => p.status !== 'Encerrado');
    if (!active.length) return null;
    const ids = new Set(all.map(p => p.id));
    const last = notices.filter(d => ids.has(d.processId)).map(d => dayOf(d.createdAt)).sort().at(-1) || null;
    const since = last || active.map(p => dayOf(p.createdAt)).sort()[0];
    return { client, processes: active, last, days: Math.max(0, daysBetween(since, today)) };
  }).filter(Boolean).sort((a, b) => b.days - a.days);
}

const greeting = name => `Olá, ${String(name || '').trim()}. Tudo bem?`;
const noticeTexts = {
  publication: ({ name, title, end }) => `${greeting(name)}\n\nSaiu uma publicação no seu caso "${title}".\n\n[EXPLIQUE EM UMA FRASE O QUE FOI DECIDIDO]\n\n${end ? `Vamos responder dentro do prazo. ` : ''}Se precisarmos de algum documento, avisamos por aqui.`,
  update: ({ name, title, stage }) => `${greeting(name)}\n\nPassando para dar notícia do seu caso "${title}".${stage ? ` Ele está na fase: ${stage}.` : ''}\n\n[CONTE A NOVIDADE OU DIGA O QUE ESTAMOS AGUARDANDO]\n\nQualquer dúvida, pode responder por aqui.`,
  exam: ({ name, title, exam }) => `${greeting(name)}\n\nA perícia do seu caso "${title}" foi marcada.\n\nData: ${exam.date ? exam.date.split('-').reverse().join('/') : '[DATA]'}\nHorário: ${exam.time || '[HORÁRIO]'}\nLocal: ${exam.place || '[LOCAL]'}\n\nChegue com antecedência e leve documento com foto.${exam.kind === 'Médica' ? ' Leve também exames, laudos e receitas que tiver.' : ''} Se não puder ir, avise o quanto antes, porque a falta pode prejudicar o caso.`,
  fee: ({ name, entries, total, brl }) => `${greeting(name)}\n\nConsta em aberto no nosso controle:\n\n${entries.map(e => `- ${e.description || e.category}: ${brl(e.amount)}, vencimento em ${e.dueDate.split('-').reverse().join('/')}`).join('\n')}\n\nTotal: ${brl(total)}\n\nSe já pagou, por favor envie o comprovante e desconsidere esta mensagem. Se precisar combinar outra data, é só responder por aqui.`
};
const noticePending = text => /\[[^\]]{3,}\]/.test(text);
