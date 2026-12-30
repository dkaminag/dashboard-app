// Regras da ficha do processo, do calendário, dos roteiros, da prescrição e da busca. Funções puras, sem tela nem rede.

// Passos usuais por tipo de trabalho. São ponto de partida: quem aplica escolhe, muda as datas e confere os prazos nos autos.
const ROTEIROS = [
  { name: 'Reclamação trabalhista, pelo trabalhador', area: 'Trabalhista', steps: [['Pedir ao cliente os documentos que faltam', 0], ['Conferir a prescrição', 0, 'Alta'], ['Levantar testemunhas e contatos', 3], ['Calcular as verbas', 7], ['Redigir a petição inicial', 12], ['Revisar com outra advogada', 14], ['Protocolar e avisar o cliente', 15, 'Alta']] },
  { name: 'Defesa trabalhista, pela empresa', area: 'Trabalhista', steps: [['Conferir nos autos a audiência e o prazo da defesa', 0, 'Alta'], ['Pedir à empresa contrato, ponto, holerites e rescisão', 0], ['Definir preposto e testemunhas', 4], ['Redigir a contestação', 8], ['Revisar com outra advogada', 10], ['Protocolar a defesa', 11, 'Alta'], ['Preparar preposto e testemunhas', 12]] },
  { name: 'Ação cível ou do consumidor', area: 'Cível', steps: [['Pedir ao cliente os documentos que faltam', 0], ['Conferir prescrição e decadência', 0, 'Alta'], ['Tentar solução com a outra parte', 3], ['Redigir a petição inicial', 10], ['Conferir custas ou pedido de gratuidade', 11], ['Revisar com outra advogada', 12], ['Protocolar e avisar o cliente', 14, 'Alta']] },
  { name: 'Contestação', area: 'Cível', steps: [['Conferir nos autos o prazo da defesa', 0, 'Alta'], ['Pedir ao cliente a versão dele e os documentos', 0], ['Separar provas e testemunhas', 4], ['Redigir a contestação', 8], ['Revisar com outra advogada', 10], ['Protocolar', 11, 'Alta']] },
  { name: 'Recurso contra sentença', area: '', steps: [['Conferir nos autos o prazo do recurso', 0, 'Alta'], ['Avaliar embargos de declaração', 1, 'Alta'], ['Decidir com o cliente se recorre', 3], ['Conferir custas e preparo', 4], ['Redigir o recurso', 7], ['Revisar com outra advogada', 9], ['Protocolar o recurso', 10, 'Alta']] },
  { name: 'Benefício do INSS negado', area: 'Previdenciário', steps: [['Pedir a carta de indeferimento e o processo administrativo', 0], ['Conferir o CNIS com o cliente', 2], ['Reunir laudos, exames e receitas', 5], ['Decidir entre recurso no INSS e ação judicial', 7, 'Alta'], ['Redigir o recurso ou a petição', 12], ['Revisar com outra advogada', 14], ['Protocolar e avisar o cliente', 15, 'Alta']] },
  { name: 'Divórcio, guarda ou alimentos', area: 'Família e sucessões', steps: [['Pedir certidões, comprovantes de renda e documentos dos bens', 0], ['Verificar se há urgência ou risco para alguém', 0, 'Alta'], ['Propor acordo à outra parte', 5], ['Redigir a minuta do acordo ou a petição', 10], ['Revisar com outra advogada', 12], ['Protocolar e avisar o cliente', 14, 'Alta']] },
  { name: 'Cobrança ou execução', area: 'Cível', steps: [['Conferir título, vencimento e prescrição', 0, 'Alta'], ['Enviar notificação ao devedor', 2], ['Atualizar o débito', 7], ['Pesquisar endereço e bens', 8], ['Redigir a ação ou a execução', 12], ['Protocolar e avisar o cliente', 15, 'Alta']] },
  { name: 'Preparação de audiência', area: '', before: true, steps: [['Confirmar data, hora, local ou link nos autos', -15, 'Alta'], ['Avisar cliente e testemunhas por escrito', -10], ['Reler o processo e listar os pontos a provar', -7], ['Preparar perguntas e proposta de acordo', -4], ['Conversar com o cliente e testar o link', -1, 'Alta']] }
];

const qty = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const openDay = iso => ![0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay()) && !PRAZO_HOLIDAYS.has(iso.slice(5));
// Passo que cai em fim de semana ou feriado nacional anda para a frente; na preparação de audiência, para trás.
function roteiroSteps(roteiro, start) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('Informe a data.');
  return roteiro.steps.map(([title, days, priority = 'Média']) => {
    let day = isoShift(start, days);
    while (!openDay(day)) day = isoShift(day, roteiro.before ? -1 : 1);
    return { title, priority, dueDate: day };
  });
}

// Só prazos de texto expresso e uso frequente. A data é o teto: causas que suspendem ou interrompem ficam com a advogada.
const PRESCRICOES = [
  { name: 'Verbas trabalhistas, depois do fim do contrato', area: 'Trabalhista', from: 'Fim do contrato de trabalho', years: 2, reach: 5, base: 'Constituição, art. 7º, XXIX, e CLT, art. 11', note: 'A ação só alcança os cinco anos anteriores ao ajuizamento. Confira a data de saída, com a projeção do aviso prévio.' },
  { name: 'Reparação de dano fora de contrato', area: 'Cível', from: 'Data do dano ou do conhecimento dele', years: 3, base: 'Código Civil, art. 206, § 3º, V', note: 'Para dano por descumprimento de contrato, o STJ tem aplicado o prazo geral de dez anos. Confira a posição atual.' },
  { name: 'Dívida líquida em documento', area: 'Cível', from: 'Vencimento da dívida', years: 5, base: 'Código Civil, art. 206, § 5º, I', note: 'Cheque, nota promissória e duplicata têm prazos próprios para a execução.' },
  { name: 'Pensão alimentícia vencida', area: 'Família e sucessões', from: 'Vencimento da parcela', years: 2, base: 'Código Civil, art. 206, § 2º', note: 'Não corre contra menor de 16 anos nem entre pais e filhos durante o poder familiar (arts. 197, II, e 198, I).' },
  { name: 'Dano por defeito de produto ou serviço', area: 'Consumidor', from: 'Conhecimento do dano e de quem o causou', years: 5, base: 'CDC, art. 27', note: '' },
  { name: 'Vício aparente em produto ou serviço durável', area: 'Consumidor', from: 'Entrega do produto ou fim do serviço', days: 90, base: 'CDC, art. 26, II', note: 'Vício oculto conta de quando aparece. A reclamação comprovada ao fornecedor impede o prazo de correr até a resposta.' },
  { name: 'Vício aparente em produto ou serviço não durável', area: 'Consumidor', from: 'Entrega do produto ou fim do serviço', days: 30, base: 'CDC, art. 26, I', note: 'Vício oculto conta de quando aparece. A reclamação comprovada ao fornecedor impede o prazo de correr até a resposta.' },
  { name: 'Cobrança contra a Fazenda Pública', area: 'Administrativo e tributário', from: 'Data do ato ou fato', years: 5, base: 'Decreto 20.910/1932, art. 1º', note: '' },
  { name: 'Direito civil sem prazo próprio na lei', area: 'Cível', from: 'Violação do direito', years: 10, base: 'Código Civil, art. 205', note: 'Use só depois de conferir que o art. 206 e as leis especiais não trazem prazo menor.' }
];
function prescricaoLimit(rule, start) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '')) throw new Error('Informe a data.');
  if (rule.days) return isoShift(start, rule.days);
  // Em anos, vence no dia de igual número; 29 de fevereiro sem correspondência passa ao dia seguinte (Código Civil, art. 132, § 3º).
  const [y, m, d] = start.split('-').map(Number);
  return new Date(Date.UTC(y + rule.years, m - 1, d)).toISOString().slice(0, 10);
}
const prescricaoAlerts = (limit, today) => [[60, 'Alta', 'faltam 60 dias'], [7, 'Crítica', 'faltam 7 dias']].map(([n, priority, text]) => ({ dueDate: isoShift(limit, -n), priority, text })).filter(a => a.dueDate >= today);

// Semanas de domingo a sábado, com os dias vizinhos que completam a primeira e a última.
function monthGrid(month) {
  const first = `${month}-01`, start = isoShift(first, -new Date(`${first}T00:00:00Z`).getUTCDay()), days = [];
  for (let day = start; days.length < 42; day = isoShift(day, 1)) { if (days.length % 7 === 0 && days.length && day.slice(0, 7) > month) break; days.push(day); }
  return days;
}
const monthShift = (month, n) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const dayMark = iso => PRAZO_HOLIDAYS.has(iso.slice(5)) ? 'Feriado' : iso.slice(5) >= '12-20' || iso.slice(5) <= '01-20' ? 'Prazos suspensos' : '';

const NOTE_PREFIX = 'Anotação ';
// O servidor mostra no navegador só estes tipos; os outros sempre baixam.
const canView = d => /^(application\/pdf|image\/(png|jpeg)|text\/plain)$/.test(d.mimeType);
const docHref = (d, view = false) => `/api/documents/${encodeURIComponent(d.id)}/content${view ? '?ver=1' : ''}`;
const DOC_KIND = name => name.startsWith(NOTE_PREFIX) ? 'note' : name.startsWith(NOTICE_PREFIX) ? 'notice' : name.startsWith(EXAM_PREFIX) ? 'exam' : 'file';

// Junta em uma linha só o que aconteceu no processo, do mais novo para o mais antigo.
function caseTimeline({ process, djen = [], tasks = [], documents = [], finance = [], agreements = [], executions = [], moves = [] }, { dayOf, brl }) {
  const out = [], add = (day, group, icon, title, detail = '', extra = {}) => { if (day) out.push({ day, group, icon, title, detail, ...extra }); };
  add(dayOf(process.createdAt), 'Processo', 'scale', 'Processo cadastrado na Central', '', { at: process.createdAt });
  for (const x of djen) add(x.availableOn, 'Intimações', 'bell', x.documentType && plain(x.documentType) !== plain(x.kind) ? `${x.kind}: ${x.documentType}` : x.kind, [x.organ, x.reviewNote].filter(Boolean).join('. '), { link: x.sourceReference, linkText: 'Certidão', hot: /sentenca|acordao|pauta/.test(plain(`${x.kind} ${x.documentType}`)) });
  for (const t of tasks) if (t.status === 'Concluída') add(dayOf(t.updatedAt), 'Tarefas', 'check', t.title, 'Tarefa concluída', { at: t.updatedAt });
  const exams = new Set(latestExams(documents).map(d => d.id));
  for (const d of documents) {
    const kind = DOC_KIND(d.name), link = docHref(d, canView(d)), day = dayOf(d.createdAt);
    if (d.name === CASE_LIST_NAME || (kind === 'exam' && !exams.has(d.id))) continue;
    const at = d.createdAt;
    if (kind === 'note') add(day, 'Anotações', 'note', 'Anotação', '', { at, textFrom: docHref(d) });
    else if (kind === 'notice') add(day, 'Anotações', 'talk', `Cliente avisado: ${d.name.slice(NOTICE_PREFIX.length).replace(/ \d{4}-\d\d-\d\d\.txt$/, '')}`, '', { at, link, linkText: 'Ler' });
    else if (kind === 'exam') add(day, 'Documentos', 'file', 'Ficha de perícia atualizada', '', { at, link, linkText: 'Ler' });
    else add(day, 'Documentos', 'file', d.name.replace(/^\[([^\]]+)\] /, '$1: '), '', { at, link, linkText: canView(d) ? 'Abrir' : 'Baixar' });
  }
  for (const e of finance) {
    const settled = ['Recebido', 'Pago'].includes(e.status);
    if (settled) add(e.settledAt || dayOf(e.updatedAt), 'Dinheiro', 'wallet', `${e.category}: ${brl(e.amount)}`, `${e.status}${e.description ? `. ${e.description}` : ''}`);
  }
  for (const a of agreements) add(a.occurredAt || dayOf(a.createdAt), 'Dinheiro', 'deal', `${a.direction}: ${brl(a.amount)}`, a.status);
  for (const x of executions) add(x.requestedAt || dayOf(x.createdAt), 'Processo', 'gavel', `${x.measure}: ${x.status.toLowerCase()}`, x.result || '');
  for (const m of moves) add(m.at && dayOf(m.at), 'Andamentos', 'refresh', m.name, m.detail || '', { at: m.at });
  return out.sort((a, b) => b.day.localeCompare(a.day) || String(b.at || '').localeCompare(String(a.at || '')));
}

// Próximo passo de cada processo: a tarefa aberta ou o prazo mais próximo, inclusive o vencido.
function nextSteps(processes, tasks) {
  const best = new Map(), put = (id, x) => { const old = best.get(id); if (!old || (x.date || '9') < (old.date || '9')) best.set(id, x); };
  for (const p of processes) if (p.nextDeadline) put(p.id, { date: p.nextDeadline, title: p.nextAction || 'Prazo do processo' });
  for (const t of tasks) if (t.processId && t.status !== 'Concluída') put(t.processId, { date: t.dueDate || '', title: t.title });
  return best;
}

function searchItems(query, { processes = [], clients = [], tasks = [], documents = [], screens = [] }) {
  const words = plain(query).split(' ').filter(Boolean), digits = onlyDigits(query);
  if (!words.length) return [];
  const titles = Object.fromEntries(processes.map(p => [p.id, p.title]));
  const score = (text, numbers = '') => { const t = plain(text); if (digits.length > 3 && onlyDigits(numbers).includes(digits)) return 3; return words.every(w => t.includes(w)) ? (t.startsWith(words[0]) ? 2 : 1) : 0; };
  const group = (name, icon, items, map) => ({ name, items: items.map(x => ({ icon, ...map(x) })).filter(x => x.score).sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, 6) });
  return [
    group('Processos', 'scale', processes, p => ({ score: score(`${p.title} ${p.clientName || ''} ${p.owner || ''}`, p.number), title: p.title, note: [p.number, p.clientName].filter(Boolean).join(', '), view: 'process', id: p.id })),
    group('Clientes', 'users', clients, c => ({ score: score(`${c.name} ${c.contact || ''} ${c.email || ''}`, c.phone), title: c.name, note: [c.phone, c.email].filter(Boolean).join(', '), client: c.id })),
    group('Tarefas', 'check-list', tasks.filter(t => t.status !== 'Concluída'), t => ({ score: score(t.title), title: t.title, note: titles[t.processId] || 'Sem processo', task: t.id })),
    group('Documentos', 'file', documents, d => ({ score: score(d.name), title: d.name, note: titles[d.processId] || 'Sem processo', document: d.id })),
    group('Telas', 'right', screens, s => ({ score: score(s.title), title: s.title, note: '', view: s.view }))
  ].filter(g => g.items.length);
}
