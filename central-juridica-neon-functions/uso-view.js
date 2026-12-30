// Navegação, tela Hoje e cadastros editáveis. Anexado depois das telas da v3.2: as funções daqui substituem as de mesmo nome.
const ROLE_NAMES = { admin: 'Administrador(a)', lawyer: 'Advogado(a)', assistant: 'Assistente', auditor: 'Auditor(a)' };
const LEAD_STEPS = ['Novo', 'Triagem pendente', 'Em análise', 'Conflito verificado', 'Encaminhado', 'Não convertido', 'Encerrado'];
const canWrite = () => state.session?.role !== 'auditor';
const refreshView = () => navigate(state.view, { keep: true, id: state.viewId });
const icon = name => `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function toast(msg) {
  const t = $('#toast');
  // O modal fica acima de tudo: dentro dele o aviso precisa morar no próprio modal.
  (modal.open ? modal : document.body).append(t);
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t.timer); t.timer = setTimeout(() => t.classList.remove('show'), 5000);
}

// Trocar de tela não busca de novo o que acabou de chegar: clientes, processos e tarefas valem por 15 segundos
// ou até a próxima gravação feita daqui.
const CORE_FRESH_MS = 15000;
let coreAt = 0, coreWrites = 0;
const coreChanged = () => { coreAt = 0; coreWrites += 1; };

async function api(path, options = {}) {
  let res, data = {}; const writes = options.method && options.method !== 'GET';
  if (writes) coreChanged();
  try { res = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } }); }
  catch { throw new Error('Sem conexão com a Central. Confira a internet e tente de novo.'); }
  finally { if (writes) coreChanged(); }
  try { data = await res.json(); } catch { /* resposta sem corpo */ }
  const error = (message, handled) => Object.assign(new Error(message), { status: res.status, data, handled });
  if (res.status === 401 && path !== '/api/login' && data.error !== 'Senha atual inválida.') { showBaseLogin(state.session ? 'Sessão expirada. Entre novamente.' : ''); throw error('Sessão expirada.', true); }
  if (res.status === 403 && data.mfaEnrollmentRequired) { showAccessSetup(); throw error('Verificação de acesso pendente.', true); }
  if (!res.ok) throw error(data.error || `Erro ${res.status}`);
  return data;
}

function showBaseLogin(message = '') {
  if (modal.open) modal.close();
  if ($('#searchBox').open) $('#searchBox').close();
  hideAccessView(); $('#appView').classList.add('hidden'); $('#loginView').classList.remove('hidden');
  $('#loginForm').reset(); content.innerHTML = '';
  Object.assign(state, { session: null, clients: [], processes: [], tasks: [], documents: [], users: [], djenQueue: [], djenTexts: null, djenError: '', moves: {} });
  $$('.count').forEach(c => { c.hidden = true; }); coreChanged();
  $('#loginError').textContent = message; authFlow.username = ''; authFlow.password = '';
}
function showLogin() { history.replaceState(null, '', location.pathname); showBaseLogin(); }
function accessShell(title, description, inner) {
  const view = ensureAccessView(); $('#loginView').classList.add('hidden'); $('#appView').classList.add('hidden'); view.classList.remove('hidden');
  const form = $('#accessForm'); form.innerHTML = `<img class="logo" src="/logo.svg" width="787" height="249" alt="Brito Peovezan, Advocacia e Consultoria"><h1>${esc(title)}</h1><p class="muted">${esc(description)}</p>${inner}<p id="accessError" class="error" role="alert"></p>`;
  return form;
}

const canSee = view => { const role = state.session?.role; return view === 'users' ? role === 'admin' : !(['audit', 'finance'].includes(view) && role === 'assistant'); };
function applyAccess() {
  for (const view of ['users', 'audit', 'finance']) $(`[data-view=${view}]`).classList.toggle('hidden', !canSee(view));
  $('#newMenu').classList.toggle('hidden', !canWrite());
  $('#userRole').innerHTML = state.session ? `${esc(state.session.name)}<small>${esc(ROLE_NAMES[state.session.role] || state.session.role)}</small>` : '';
}

// Números do menu: vermelho quando há algo vencido ou de hoje.
function setCount(name, n, hot = false) {
  for (const badge of $$(`[data-count=${name}]`)) { badge.hidden = !n; badge.textContent = n > 999 ? '999+' : n; badge.classList.toggle('hot', hot); }
}
async function refreshCore() {
  if (Date.now() - coreAt < CORE_FRESH_MS) return;
  const writes = coreWrites, [c, p, t] = await Promise.all([api('/api/clients'), api('/api/processes'), api('/api/tasks')]);
  if (writes === coreWrites) coreAt = Date.now();
  Object.assign(state, { clients: c.clients, processes: p.processes, tasks: t.tasks });
  const today = todayIso(); setCount('tasks', dueItems().filter(x => x.date <= today).length, true);
}
// Quem entra direto em outra tela também vê quantas intimações esperam revisão.
async function loadCounts() { try { const [d] = await Promise.all([api('/api/djen'), refreshCore()]); djenCount(d); } catch { /* a tela aberta mostra o erro dela */ } }
function showApp() { $('#loginView').classList.add('hidden'); $('#appView').classList.remove('hidden'); applyAccess(); setTimeout(() => { if (state.view !== 'dashboard' && state.view !== 'djen') loadCounts(); }, 1500); }

const VIEWS = {
  dashboard: ['Hoje', () => renderDashboard()], djen: ['Intimações', () => renderDjen()], tasks: ['Tarefas e prazos', () => renderTasks()], calendar: ['Calendário', () => renderCalendar()],
  processes: ['Processos', () => renderProcesses()], process: ['Processo', () => renderProcess(state.viewId)], clients: ['Clientes', () => renderClients()], atendimento: ['Atendimento', () => renderAtendimento()], agreements: ['Acordos', () => renderAgreements()], executions: ['Execuções', () => renderExecutions()],
  rotina: ['Rotina', () => renderRotina()], finance: ['Financeiro', () => renderFinance()], documents: ['Documentos', () => renderDocuments()], leads: ['Contatos do site', () => renderLeads()],
  reports: ['Relatórios', () => renderReports()], preventive: ['Trabalhista preventivo', async () => { await renderPreventive(); $('#newPreventive').hidden = !canWrite(); }], evidence: ['Evidências', () => renderEvidence()],
  integrations: ['Integrações', () => renderIntegrations()], audit: ['Histórico', () => renderAudit()], users: ['Usuários', () => renderUsers()]
};
const menu = open => {
  const was = $('.sidebar').classList.contains('open');
  $('.sidebar').classList.toggle('open', open); $('#menuShade').hidden = !open; $('#menuOpen').setAttribute('aria-expanded', open);
  if (open) ($('#nav .active') || $('#nav button')).focus(); else if (was) $('#menuOpen').focus();
};
const readRoute = () => { const [view, id = ''] = location.hash.slice(1).split('/'); return { view, id: decodeURIComponent(id) }; };

let navTurn = 0, navLast = Promise.resolve(), navStarted = false;
async function navigate(view, { keep = false, id = '' } = {}) {
  // No primeiro carregamento vale o endereço: atualizar a página não volta para o início.
  const asked = readRoute();
  if (!navStarted && view === 'dashboard' && VIEWS[asked.view]) ({ view, id } = asked);
  navStarted = true;
  if (!VIEWS[view] || !canSee(view) || (view === 'process' && !id)) view = 'dashboard';
  const turn = ++navTurn, lit = view === 'process' ? 'processes' : view;
  state.view = view; state.viewId = view === 'process' ? id : '';
  $$('[data-view],[data-go]').forEach(b => { const on = (b.dataset.view || b.dataset.go) === lit; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('#navMore').open ||= Boolean($(`#navMore [data-view=${lit}]`));
  $('#nav .active')?.scrollIntoView({ block: 'nearest' });
  if ($('.sidebar').classList.contains('open')) menu(false);
  $('#newMenu').open = false;
  $('#pageTitle').textContent = VIEWS[view][0];
  const route = `#${view}${state.viewId ? `/${encodeURIComponent(state.viewId)}` : ''}`;
  if (location.hash !== route) history[asked.view ? 'pushState' : 'replaceState'](null, '', route);
  content.classList.add('loading');
  // Uma tela por vez: a anterior termina antes, e só a última pedida aparece.
  const run = navLast.then(async () => {
    if (turn !== navTurn) return;
    try { await VIEWS[view][1](); if (!keep) scrollTo(0, 0); if (view === 'dashboard') djenNotice(); }
    catch (error) {
      if (error.handled || turn !== navTurn) return;
      content.innerHTML = `<div class="panel"><h3>Não consegui abrir esta tela</h3><p>${esc(error.message)}</p><button class="primary" id="tryAgain">Tentar de novo</button></div>`;
      $('#tryAgain').onclick = refreshView;
    } finally { if (turn === navTurn) content.classList.remove('loading'); }
  });
  navLast = run;
  return run;
}
addEventListener('popstate', () => { if (!state.session) return; const { view, id } = readRoute(); if (modal.open) modal.close(); navigate(VIEWS[view] ? view : 'dashboard', { id }); });
document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) navigate(b.dataset.go); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('.sidebar').classList.contains('open')) menu(false); });
$('#menuOpen').onclick = () => menu(!$('.sidebar').classList.contains('open'));
$('#menuShade').onclick = () => menu(false);
$('#ownPassword').onclick = () => { if ($('.sidebar').classList.contains('open')) menu(false); openOwnPassword(); };

// Ação de botão fora de formulário: trava durante o envio e mostra o erro.
const act = fn => async event => { const b = event.currentTarget; b.disabled = true; try { await fn(b); } catch (error) { if (!error.handled) toast(error.message); } finally { b.disabled = false; } };

// Dinheiro sempre no formato daqui, qualquer que seja o idioma do navegador.
function moneyField(input) {
  const value = input.value;
  Object.assign(input, { type: 'text', inputMode: 'decimal', placeholder: '1.500,50' });
  input.removeAttribute('min'); input.removeAttribute('step'); input.dataset.money = '1';
  if (value !== '') input.value = Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formValues(form) {
  const fd = new FormData(form);
  for (const input of $$('[data-money]', form)) {
    if (!input.value.trim()) continue;
    const value = parseMoney(input.value);
    if (value === null) { input.focus(); throw new Error(`Escreva "${input.closest('label')?.firstChild.textContent.trim() || 'Valor'}" assim: 1.500,50.`); }
    fd.set(input.name, String(value));
  }
  return fd;
}

function openModal(title, body, onSubmit, submitLabel = 'Salvar', showFooter = true) {
  $('#modalBody').innerHTML = `<div class="modal-head"><h3 id="modalTitle" tabindex="-1" autofocus>${esc(title)}</h3><button type="button" id="closeModal" class="secondary">Fechar</button></div><div class="modal-content">${body}</div><p class="error modal-error" id="modalError" role="alert"></p>${showFooter && onSubmit ? `<div class="modal-actions"><button type="button" id="cancelModal" class="secondary">Cancelar</button><button type="submit" class="primary">${esc(submitLabel)}</button></div>` : ''}`;
  modal.setAttribute('aria-labelledby', 'modalTitle');
  const form = $('#modalForm'); let dirty = false;
  // Cadastro novo não escolhe processo nem cliente sozinho: o primeiro da lista ia junto quando ninguém reparava.
  $$('select[name=processId],select[name=clientId]', form).forEach(select => {
    const none = !select.options.length;
    // Lista vazia e não obrigatória é preenchida depois, pela própria janela.
    if (select.querySelector('option[selected],option[value=""]') || (none && !select.required)) return;
    select.prepend(new Option(none ? 'Nenhum cadastrado' : 'Escolha', '', true, true)); select.required = true;
  });
  $$('input[type=number][step="0.01"]', form).forEach(moneyField);
  const leave = () => !(dirty && onSubmit) || confirm('Descartar o que você digitou?');
  form.oninput = () => { dirty = true; };
  $('#closeModal').onclick = () => { if (leave()) modal.close(); };
  if ($('#cancelModal')) $('#cancelModal').onclick = $('#closeModal').onclick;
  modal.oncancel = e => { if (e.target === modal && !leave()) e.preventDefault(); };
  modal.onclose = () => { document.body.append($('#toast')); };
  form.onsubmit = async e => {
    e.preventDefault(); if (!onSubmit) return;
    const btn = form.querySelector('[type=submit]'), turn = $('#modalTitle');
    if (btn) btn.disabled = true; $('#modalError').textContent = '';
    try { await onSubmit(formValues(form)); if ($('#modalTitle') === turn) modal.close(); }
    catch (error) { if (!error.handled && $('#modalError')) $('#modalError').textContent = error.message; }
    finally { if (btn) btn.disabled = false; }
  };
  if (!modal.open) modal.showModal();
  $('.modal-content', form).scrollTop = 0;
  if (matchMedia('(pointer:fine)').matches) form.querySelector('.modal-content :is(input,select,textarea):not([type=hidden],[type=file])')?.focus();
}

// No celular cada linha de tabela vira um cartão; o título da coluna vai junto.
new MutationObserver(() => $$('.table-wrap table:not([data-ready])').forEach(t => {
  t.dataset.ready = '1'; const heads = $$('thead th', t).map(h => h.textContent.trim());
  $$('tbody tr', t).forEach(r => [...r.children].forEach((c, i) => { if (heads[i]) c.dataset.label = heads[i]; }));
})).observe(document.body, { childList: true, subtree: true });

// ---------- Hoje ----------
function dueItems() {
  const title = Object.fromEntries(state.processes.map(p => [p.id, p.title]));
  return [...state.tasks.filter(t => t.status !== 'Concluída' && t.dueDate).map(t => ({ kind: 'task', id: t.id, date: t.dueDate, title: t.title, processId: t.processId, note: title[t.processId] || 'Sem processo', priority: t.priority })),
    ...state.processes.filter(p => p.status !== 'Encerrado' && p.nextDeadline).map(p => ({ kind: 'process', id: p.id, date: p.nextDeadline, title: p.nextAction || 'Prazo do processo', processId: p.id, note: p.title }))]
    .sort((a, b) => a.date.localeCompare(b.date));
}
const days = n => qty(n, 'dia');
const dueWhen = n => n < 0 ? `${days(-n)} de atraso` : n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : `Em ${n} dias`;
function dueCard(x, today) {
  const n = x.date ? daysBetween(today, x.date) : null, [, m, d] = (x.date || '').split('-');
  return `<div class="list-item due-item"><div class="due-day ${n !== null && n < 0 ? 'late' : ''}">${x.date ? `<b>${d}/${m}</b><small>${dueWhen(n)}</small>` : '<small>Sem data</small>'}</div><div><strong>${esc(x.title)}</strong> ${['Crítica'].includes(x.priority) ? '<span class="badge high">Crítica</span>' : ''}<br><small>${esc(x.note)}</small></div><div class="toolbar-actions">${x.kind === 'task' && canWrite() ? `<button class="secondary task-state" data-id="${esc(x.id)}" data-status="Concluída">Concluir</button>` : ''}${x.processId ? `<button class="action-link process-open" data-id="${esc(x.processId)}">Abrir processo</button>` : x.kind === 'task' && canWrite() ? `<button class="action-link task-edit" data-id="${esc(x.id)}">Editar</button>` : ''}</div></div>`;
}
function bindTaskState() {
  $$('.task-state').forEach(b => { b.onclick = act(async () => { await api(`/api/tasks/${b.dataset.id}`, { method: 'PATCH', body: JSON.stringify({ status: b.dataset.status }) }); toast(b.dataset.status === 'Concluída' ? 'Tarefa concluída. Para desfazer, abra Tarefas e prazos › Concluídas.' : 'Tarefa reaberta.'); await refreshView(); }); });
  $$('.task-edit').forEach(b => { b.onclick = () => openTaskForm(state.tasks.find(t => t.id === b.dataset.id)); });
}
// Anel do logotipo: enche conforme as tarefas do dia são concluídas.
function dayRing(done, open) {
  const total = done + open, around = 2 * Math.PI * 47, part = total ? done / total : 1;
  return `<svg class="anel" viewBox="0 0 112 112" role="img" aria-label="${total ? `${done} de ${total} concluídas hoje` : 'Nada para hoje'}"><circle class="trilho" cx="56" cy="56" r="47"/><circle class="feito" cx="56" cy="56" r="47" stroke-dasharray="${around}" stroke-dashoffset="${around * (1 - part)}" transform="rotate(180 56 56)"/><text x="56" y="68">${open}</text></svg>`;
}

async function renderDashboard() {
  const role = state.session?.role;
  const [, finance, leads, docs] = await Promise.all([refreshCore(), role === 'assistant' ? null : api('/api/finance').catch(() => null), api('/api/leads').catch(() => null), api('/api/documents').catch(() => null)]);
  const today = todayIso(), items = dueItems(), due = items.filter(x => x.date <= today), late = due.filter(x => x.date < today).length, soon = items.filter(x => x.date > today && daysBetween(today, x.date) <= 7), next = items.find(x => x.date > today);
  const undated = state.tasks.filter(t => t.status !== 'Concluída' && !t.dueDate).map(t => ({ kind: 'task', id: t.id, title: t.title, processId: t.processId, note: state.processes.find(p => p.id === t.processId)?.title || 'Sem processo', priority: t.priority }));
  const done = state.tasks.filter(t => t.status === 'Concluída' && dayInBrazil(t.updatedAt) === today).length, active = state.processes.filter(p => p.status !== 'Encerrado');
  const overdue = finance ? overdueByClient(finance.entries, today) : [], fresh = (leads?.leads || []).filter(l => l.status === 'Novo' && !isTestLead(l)).length; setCount('leads', fresh);
  const steps = nextSteps(active, state.tasks), idle = active.filter(p => !steps.has(p.id)).length;
  const silent = docs ? silentClients({ clients: state.clients, processes: state.processes, documents: docs.documents, today, dayOf: dayInBrazil }).filter(s => s.days >= SILENT_DAYS).length : 0;
  const row = (text, view, label) => `<div class="list-item toolbar"><span>${text}</span><button class="action-link" data-go="${view}">${label}</button></div>`;
  const others = [idle && row(`${qty(idle, 'processo')} sem próximo passo`, 'processes', 'Ver'), overdue.length && row(`Honorários vencidos: ${money(overdue.reduce((s, g) => s + g.total, 0))}`, 'rotina', 'Cobrar'), laborDue(state.clients, today).length && row(`Conferir ações trabalhistas de ${qty(laborDue(state.clients, today).length, 'empresa')}`, 'djen', 'Conferir'), silent && row(`${qty(silent, 'cliente')} há mais de ${SILENT_DAYS} dias sem notícia`, 'rotina', 'Avisar'), fresh && row(`${qty(fresh, 'contato novo', 'contatos novos')} do site`, 'leads', 'Atender')].filter(Boolean).join('');
  const headline = due.length ? `${due.length} para resolver hoje` : 'Nada vence hoje', lead = [late && `${late} em atraso`, soon.length ? `${soon.length} nos próximos 7 dias` : next && `o próximo é em ${date(next.date)}`, done && `${qty(done, 'concluída')} hoje`].filter(Boolean).join(', ');
  content.innerHTML = `<div class="hoje"><div class="stack">
      <div class="resumo">${dayRing(done, due.length)}<div><h2>${headline}</h2><p>${lead ? `${lead[0].toUpperCase()}${lead.slice(1)}.` : 'Os prazos cadastrados aparecem aqui.'}</p></div></div>
      ${!state.processes.length && canWrite() ? '<div class="panel"><h3>Comece pela planilha do escritório</h3><p>A Central lê o arquivo do Excel inteiro e traz clientes, processos, audiências e pendências de uma vez.</p><div class="quick"><button class="primary" id="startImport">Importar planilha</button></div></div>' : ''}
      <div class="panel"><h3>Vencidos e de hoje</h3><div class="list">${due.map(x => dueCard(x, today)).join('') || '<div class="empty">Nada vencido nem para hoje no que está cadastrado.</div>'}</div></div>
      <div class="panel"><div class="toolbar"><h3>Próximos 7 dias</h3><button class="action-link" data-go="calendar">Abrir calendário</button></div><div class="list">${soon.map(x => dueCard(x, today)).join('') || '<div class="empty">Nenhum prazo cadastrado para os próximos dias.</div>'}</div></div>
      ${undated.length ? `<details class="panel"><summary>Tarefas sem data (${undated.length})</summary><div class="list">${undated.map(x => dueCard(x, today)).join('')}</div></details>` : ''}
    </div><div class="stack"><div id="djenSlot"></div>
      ${others ? `<div class="panel"><h3>Também pede atenção</h3><div class="list">${others}</div></div>` : ''}
      <div class="panel"><h3>Carteira</h3><dl class="facts"><dt>Processos ativos</dt><dd>${active.length}</dd><dt>Risco elevado</dt><dd>${active.filter(p => ['Alto', 'Médio-alto'].includes(p.risk)).length}</dd><dt>Clientes ativos</dt><dd>${state.clients.filter(c => c.status !== 'Inativo').length}</dd><dt>Tarefas abertas</dt><dd>${state.tasks.filter(t => t.status !== 'Concluída').length}</dd></dl></div>
    </div></div>`;
  bindProcessLinks(); bindTaskState();
  if ($('#startImport')) $('#startImport').onclick = openImport;
}

function downloadCalendar(items) {
  const today = todayIso(), next = items.filter(x => x.date >= today);
  if (!next.length) return toast('Não há prazo futuro para levar.');
  const url = URL.createObjectURL(new Blob([calendarFile(next.map(x => ({ id: `${x.kind}-${x.id}`, date: x.date, title: x.title, note: `${x.note}\nConfira o prazo nos autos.` })))], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'prazos-central.ics' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast(`${qty(next.length, 'prazo')} no arquivo. Abra-o para incluir na agenda. Mudanças futuras exigem baixar de novo.`);
}

// ---------- Clientes ----------
async function renderClients() {
  await refreshCore();
  content.innerHTML = `<div class="toolbar"><input id="clientSearch" class="search" type="search" aria-label="Buscar cliente" placeholder="Nome, contato, e-mail ou telefone">${canWrite() ? '<div class="toolbar-actions"><button id="importSheet" class="secondary">Importar planilha</button><button id="newClient" class="primary">Novo cliente</button></div>' : ''}</div><div class="panel" id="clientPanel"></div>`;
  const draw = () => {
    const q = plain($('#clientSearch').value), phone = onlyDigits($('#clientSearch').value);
    $('#clientPanel').innerHTML = clientTable(state.clients.filter(c => plain(`${c.name} ${c.contact} ${c.email}`).includes(q) || (phone.length > 3 && onlyDigits(c.phone).includes(phone))));
    $$('.client-open').forEach(b => { b.onclick = act(() => openClient(b.dataset.id)); });
  };
  $('#clientSearch').oninput = draw; draw();
  if ($('#newClient')) { $('#newClient').onclick = () => openClientForm(); $('#importSheet').onclick = openImport; }
}
function clientTable(items) {
  if (!items.length) return '<div class="empty">Nenhum cliente encontrado.</div>';
  const count = id => state.processes.filter(p => p.clientId === id && p.status !== 'Encerrado').length;
  return `<div class="table-wrap"><table><thead><tr><th>Cliente</th><th>Tipo</th><th>Contato</th><th>Processos ativos</th></tr></thead><tbody>${items.map(c => `<tr><td><button class="action-link client-open" data-id="${esc(c.id)}">${esc(c.name)}</button>${c.status === 'Inativo' ? ' <span class="badge">Inativo</span>' : ''}<small>${esc(c.email)}</small></td><td>${esc(c.type)}</td><td>${esc([c.contact, c.phone].filter(Boolean).join(', ') || '—')}</td><td>${count(c.id)}</td></tr>`).join('')}</tbody></table></div>`;
}
function openClientForm(c = null) {
  const keyOf = onceKeys(), types = ['Empresa', 'Pessoa física'], isPerson = plain(c?.type) === 'pessoa fisica';
  openModal(c ? 'Editar cliente' : 'Novo cliente', `<div class="form-grid"><label class="wide">Nome<input name="name" value="${esc(c?.name || '')}" maxlength="160" required></label><label>Tipo<select name="type">${types.map((t, i) => `<option ${Boolean(i) === isPerson ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="wide">Razão social<input name="legalName" value="${esc(c?.legalName || '')}" maxlength="160" placeholder="Como aparece no processo, sem abreviar"></label><label>CNPJ<input name="cnpj" value="${esc(c?.cnpj || '')}" maxlength="20" placeholder="00.000.000/0000-00"></label><label>Contato<input name="contact" value="${esc(c?.contact || '')}"></label><label>E-mail<input name="email" type="email" value="${esc(c?.email || '')}"></label><label>Telefone com DDD<input name="phone" type="tel" value="${esc(c?.phone || '')}"></label>${c ? `<label>Situação<select name="status">${['Ativo', 'Inativo'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>` : ''}<label class="check-line wide"><input type="checkbox" name="watch" ${c?.watch ? 'checked' : ''}> Vigiar esta empresa</label><p class="muted wide">Procura publicações pelo nome no DJEN, mesmo sem a OAB de vocês, e lembra toda semana de conferir a certidão trabalhista. O nome é enviado ao CNJ, em consulta pública.</p></div>`, async fd => {
    const row = { ...Object.fromEntries(fd), watch: fd.has('watch') };
    if (row.cnpj && !cnpjValid(row.cnpj)) throw new Error('CNPJ inválido. Confira os números.');
    if (row.watch && !row.legalName.trim()) throw new Error('Para vigiar, escreva a razão social completa.');
    const same = state.clients.find(x => x.id !== c?.id && plain(x.name) === plain(row.name));
    if (same && !confirm(`Já existe o cliente "${same.name}". Salvar mesmo assim?`)) throw new Error('Nada foi salvo.');
    if (c) await api(`/api/clients/${c.id}`, { method: 'PATCH', body: JSON.stringify(row) }); else await postOnce('/api/clients', row, keyOf);
    toast(c ? 'Cliente atualizado.' : 'Cliente cadastrado.'); await refreshView();
  });
}

const IMPORT_GROUPS = [['clients', 'Clientes'], ['cases', 'Processos e casos'], ['events', 'Audiências e compromissos futuros'], ['missing', 'Pendências com clientes e órgãos']];
function openImport() {
  const keyOf = onceKeys(); let plan = null, groups = {};
  openModal('Importar planilha', `<p>Envie a planilha inteira do escritório. A Central acha sozinha as abas de processos, clientes, prazos e pendências, e mostra tudo antes de gravar.</p>
    <label class="drop" id="importDrop">Escolher arquivo<small>Excel (.xlsx) ou CSV, até 20 MB</small><input type="file" id="importFile" accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"></label>
    <details><summary>Como baixar do Google Planilhas</summary><p class="muted">No computador: Arquivo › Fazer download › Microsoft Excel. No celular: menu de três pontos › Compartilhar e exportar › Salvar como › Excel.</p></details>
    <details id="importPaste"><summary>Prefiro colar as células</summary><label>Copie a lista com a linha de títulos<textarea id="importText" rows="5"></textarea></label><p><button type="button" class="secondary" id="importRead">Conferir o que colei</button></p></details>
    <div id="importPlan" aria-live="polite"></div>`, async () => {
    if (!plan) throw new Error('Escolha o arquivo primeiro.');
    const on = k => $(`#importPlan [name=${k}]`)?.checked, chosen = Object.fromEntries(IMPORT_GROUPS.map(([k]) => [k, on(k) ? groups[k] : []]));
    // Processo novo precisa do cliente dele, mesmo que a lista de clientes esteja desmarcada.
    const needed = new Set(chosen.cases.map(r => r.clientKey)), clients = groups.clients.filter(c => chosen.clients.includes(c) || needed.has(c.key));
    const total = clients.length + chosen.cases.length + chosen.events.length + chosen.missing.length;
    if (!total) throw new Error('Marque ao menos um grupo para importar.');
    const ids = new Map(plan.known), made = new Map(); let done = 0;
    const step = () => { done += 1; $('#importPlan').textContent = `Importando ${done} de ${total}. Mantenha esta tela aberta.`; };
    // Se a conexão cair, confirmar de novo não duplica: cada linha tem sua chave.
    try {
      for (const { key, client } of clients) { ids.set(key, (await postOnce('/api/clients', client, keyOf)).client.id); step(); }
      for (const r of chosen.cases) { made.set(r.key, (await postOnce('/api/processes', { ...r.process, clientId: ids.get(r.clientKey) }, keyOf)).process.id); step(); }
      for (const t of [...chosen.events, ...chosen.missing]) { await postOnce('/api/tasks', { ...t.task, processId: t.ref?.id || made.get(t.ref?.key) || '' }, keyOf); step(); }
    } catch (error) { throw Object.assign(new Error(`Parou em ${done} de ${total}. ${error.message} Toque em Importar para continuar de onde parou.`), { handled: error.handled }); }
    toast(`Importado: ${[[clients.length, 'cliente'], [chosen.cases.length, 'processo'], [chosen.events.length + chosen.missing.length, 'tarefa']].filter(x => x[0]).map(x => qty(...x)).join(', ')}.`); await refreshView();
  }, 'Importar');
  const out = $('#importPlan'), fail = message => { plan = null; out.innerHTML = `<p class="danger-text"><strong>${esc(message)}</strong></p>`; };
  const check = async load => {
    plan = null; out.innerHTML = '<p class="muted">Lendo a planilha…</p>';
    try { const [sheets] = await Promise.all([load(), refreshCore()]); plan = planImport(sheets, { ...state, today: todayIso() }); } catch (error) { if (!error.handled) fail(error.message); return; }
    groups = { clients: plan.newClients, cases: plan.rows.filter(r => r.state === 'novo'), events: plan.jobs.filter(x => x.kind === 'events'), missing: plan.jobs.filter(x => x.kind === 'missing') };
    const label = (k, x) => k === 'clients' ? [x.client.name, ''] : k === 'cases' ? [x.label, x.warn || x.process.number] : [x.label, x.task.dueDate ? date(x.task.dueDate) : 'sem data'];
    const list = rows => `<ul>${rows.slice(0, 40).map(([a, b]) => `<li>${esc(a)}${b ? ` <small>${esc(b)}</small>` : ''}</li>`).join('')}${rows.length > 40 ? `<li>e mais ${rows.length - 40}</li>` : ''}</ul>`;
    const have = IMPORT_GROUPS.filter(([k]) => groups[k].length), same = plan.rows.filter(r => r.state === 'existe'), out2 = plan.rows.filter(r => r.state === 'fora');
    out.innerHTML = `<h4>${have.length ? 'Confira o que vai entrar' : 'Nada novo nesta planilha'}</h4>${have.map(([k, title]) => `<div class="import-group"><label class="check-line"><input type="checkbox" name="${k}" checked> ${title}: ${groups[k].length}</label><details><summary>Ver lista</summary>${list(groups[k].map(x => label(k, x)))}</details></div>`).join('')}
      ${same.length ? `<details><summary>Já cadastrados, ficam como estão: ${same.length}</summary>${list(same.map(r => [r.label, '']))}</details>` : ''}${out2.length ? `<details><summary>Não entram: ${out2.length}</summary>${list(out2.map(r => [r.label, `${r.sheet}, linha ${r.line}: ${r.why}`]))}</details>` : ''}
      <details><summary>Colunas lidas</summary><ul>${plan.used.map(u => `<li><strong>${esc(u.name)}:</strong> ${esc(u.read.join(', '))}.${u.skipped.length ? ` <small>Não usei: ${esc(u.skipped.join(', '))}.</small>` : ''}</li>`).join('')}</ul></details>
      <p class="muted">${plan.past ? `${qty(plan.past, 'compromisso com data passada ficou', 'compromissos com data passada ficaram')} de fora. ` : ''}Sua planilha não é alterada. Tarefas, clientes e processos importados não podem ser apagados depois, só encerrados.</p>`;
    out.scrollIntoView({ block: 'start' });
  };
  const text = $('#importText'), pickFile = file => { if (!file) return; if (file.size > 20 * 1024 * 1024) return fail('O arquivo passa de 20 MB. Envie só a aba Processos em CSV.'); $('#importDrop').firstChild.textContent = file.name; check(async () => readSpreadsheet(await file.arrayBuffer(), file.name)); };
  $('#importFile').onchange = e => pickFile(e.target.files[0]);
  const drop = $('#importDrop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); pickFile(e.dataTransfer.files[0]); };
  text.oninput = () => { plan = null; out.innerHTML = ''; };
  $('#importRead').onclick = act(() => check(async () => { if (!text.value.trim()) throw new Error('Cole as células no campo acima.'); return readSpreadsheet(text.value); }));
}

// ---------- Processos ----------
async function renderProcesses() {
  await refreshCore();
  content.innerHTML = `<div class="toolbar"><div class="toolbar-actions grow"><input id="processSearch" class="search" type="search" aria-label="Buscar processo" placeholder="Processo, cliente ou número"><select id="processFilter" class="filter" aria-label="Situação"><option value="on">Ativos</option><option value="idle">Sem próximo passo</option><option value="off">Encerrados</option><option value="">Todos</option></select></div>${canWrite() ? '<div class="toolbar-actions"><button id="importSheet" class="secondary">Importar planilha</button><button id="newProcess" class="primary">Novo processo</button></div>' : ''}</div><div class="panel" id="processPanel"></div>`;
  const steps = nextSteps(state.processes, state.tasks), fits = { on: p => p.status !== 'Encerrado', off: p => p.status === 'Encerrado', idle: p => p.status !== 'Encerrado' && !steps.has(p.id), '': () => true };
  const draw = () => {
    const raw = $('#processSearch').value, q = plain(raw), n = onlyDigits(raw), f = $('#processFilter').value;
    $('#processPanel').innerHTML = processTable(state.processes.filter(p => fits[f](p) && (plain(`${p.title} ${p.clientName}`).includes(q) || (n.length > 3 && onlyDigits(p.number).includes(n)))), steps);
    bindProcessLinks();
  };
  $('#processSearch').oninput = draw; $('#processFilter').onchange = draw; draw();
  if ($('#newProcess')) { $('#newProcess').onclick = () => openProcessForm(); $('#importSheet').onclick = openImport; }
}
function processTable(items, steps = nextSteps(state.processes, state.tasks)) {
  if (!items.length) return '<div class="empty">Nenhum processo nesta lista.</div>';
  const today = todayIso(), step = p => { const x = steps.get(p.id); return x ? `${x.date ? `<span class="${x.date < today ? 'danger-text' : ''}">${date(x.date)}</span>` : 'Sem data'}<small>${esc(x.title)}</small>` : '<span class="muted">Sem próximo passo</span>'; };
  return `<div class="table-wrap"><table class="t-casos"><thead><tr><th>Processo</th><th>Cliente</th><th>Área</th><th>Próximo passo</th></tr></thead><tbody>${items.map(p => `<tr><td><button class="action-link process-open" data-id="${esc(p.id)}">${esc(p.title)}</button><small>${esc(p.number || 'Sem número')}</small>${['Alto', 'Médio-alto'].includes(p.risk) ? `<div class="flags"><span class="badge high">Risco ${esc(p.risk.toLowerCase())}</span></div>` : ''}</td><td>${esc(p.clientName || state.clients.find(c => c.id === p.clientId)?.name || '—')}</td><td>${esc(p.area)}</td><td>${step(p)}</td></tr>`).join('')}</tbody></table></div>`;
}
function bindProcessLinks() { $$('.process-open').forEach(b => { b.onclick = () => openProcess(b.dataset.id); }); }
function openProcess(id) { if (modal.open) modal.close(); return navigate('process', { id }); }

function processFields(p = {}) {
  const options = (list, now) => [...(now && !list.includes(now) ? [now] : []), ...list].map(v => `<option ${v === now ? 'selected' : ''}>${esc(v)}</option>`).join('');
  const text = (label, name, rows = 3) => `<label class="wide">${label}<textarea name="${name}" rows="${rows}">${esc(p[name] || '')}</textarea></label>`, amount = (label, name) => `<label>${label}<input name="${name}" type="number" min="0" step="0.01" value="${p[name] ?? ''}"></label>`;
  const people = [...new Set([state.session?.name, ...state.processes.map(x => x.owner), ...state.tasks.map(x => x.owner)].filter(Boolean))], filled = (...names) => names.some(n => p[n] !== null && p[n] !== undefined && p[n] !== '');
  return `<div class="form-grid"><label class="wide">Título<input name="title" value="${esc(p.title || '')}" minlength="3" maxlength="200" placeholder="Maria da Silva x Loja Tal" required></label><label>Número do processo<input name="number" value="${esc(p.number || '')}" placeholder="0000000-00.0000.0.00.0000"></label><label>Cliente<select name="clientId" required>${state.clients.map(c => `<option value="${esc(c.id)}" ${p.clientId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label><label>Área<select name="area">${options(AREAS, p.area || 'Cível')}</select></label><label>Risco<select name="risk">${options(['Baixo', 'Médio-baixo', 'Médio', 'Médio-alto', 'Alto'], p.risk || 'Médio')}</select></label><label>Fase<input name="stage" value="${esc(p.stage || 'Análise inicial')}"></label><label>Responsável<input name="owner" list="people" value="${esc(p.owner || '')}"><datalist id="people">${people.map(n => `<option value="${esc(n)}"></option>`).join('')}</datalist></label><label>Próximo prazo<input name="nextDeadline" type="date" value="${esc(p.nextDeadline || '')}"></label>${text('Próxima providência', 'nextAction', 2)}</div>
    <details ${filled('requestedValue', 'agreementInitial', 'agreementCeiling') ? 'open' : ''}><summary>Valores e margem de acordo</summary><div class="form-grid">${amount('Valor pedido', 'requestedValue')}${amount('Proposta inicial', 'agreementInitial')}${amount('Teto de acordo', 'agreementCeiling')}</div></details>
    <details ${filled('facts', 'ourThesis', 'opposingThesis', 'evidence', 'strategy') ? 'open' : ''}><summary>Fatos, teses e provas</summary><div class="form-grid">${text('Fatos', 'facts')}${text('Nossa tese', 'ourThesis')}${text('Tese da outra parte', 'opposingThesis')}${text('Provas', 'evidence')}${text('Estratégia', 'strategy')}</div></details>`;
}
const processStatus = p => { const list = ['Ativo', 'Suspenso', 'Encerrado'], now = p?.status || 'Ativo'; return `<div class="form-grid"><label class="wide">Situação<select name="status">${(list.includes(now) ? list : [now, ...list]).map(s => `<option ${s === now ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label></div>`; };
function checkNumber(fd) {
  const n = onlyDigits(fd.get('number'));
  if (n && !cnjCheck(n) && !confirm('O número não confere com o padrão do CNJ. Com ele errado, as intimações não se ligam ao processo. Salvar assim?')) throw new Error('Confira o número do processo.');
}
function openProcessForm(preset = {}, { names = [], after } = {}) {
  const keyOf = onceKeys();
  openModal('Novo processo', processFields(preset), async fd => {
    checkNumber(fd);
    const { newClient, newType, ...row } = Object.fromEntries(fd), name = newClient.trim(), twin = state.processes.find(p => sameNumber(p.number, row.number));
    if (twin && !confirm(`Já existe um processo com este número: "${twin.title}". Cadastrar outro?`)) throw new Error('Nada foi salvo.');
    if (name) {
      const known = state.clients.find(c => plain(c.name) === plain(name));
      row.clientId = known ? known.id : (await postOnce('/api/clients', { name, type: newType, status: 'Ativo' }, keyOf)).client.id;
    }
    if (!row.clientId) throw new Error('Escolha o cliente ou escreva o nome do cliente novo.');
    await postOnce('/api/processes', row, keyOf);
    toast('Processo cadastrado.');
    if (after) await after(); else await refreshView();
  }, 'Salvar processo');
  const select = $('#modalForm [name=clientId]'), list = names.map(n => `<option value="${esc(n)}"></option>`).join('');
  select.required = false;
  select.closest('label').insertAdjacentHTML('afterend', `<label>Ou cliente novo<input name="newClient" list="partyNames" maxlength="160" autocomplete="off" placeholder="${names.length ? 'Toque para ver as partes' : 'Nome'}"><datalist id="partyNames">${list}</datalist></label><label>Tipo do cliente novo<select name="newType"><option>Pessoa física</option><option>Empresa</option></select></label>`);
}
// ---------- Tarefas ----------
async function renderTasks() {
  await refreshCore();
  content.innerHTML = `<div class="toolbar"><div class="toolbar-actions grow"><input id="taskSearch" class="search" type="search" aria-label="Buscar tarefa" placeholder="Tarefa, processo ou responsável"><select id="taskFilter" class="filter" aria-label="Situação"><option value="open">Abertas</option><option value="done">Concluídas</option><option value="">Todas</option></select></div><div class="toolbar-actions"><button id="calendarFile" class="secondary">Levar para a agenda</button>${canWrite() ? '<button id="newTask" class="primary">Nova tarefa</button>' : ''}</div></div><div class="panel" id="taskPanel"></div>`;
  const pm = Object.fromEntries(state.processes.map(p => [p.id, `${p.title} ${p.clientName}`]));
  const draw = () => {
    const q = plain($('#taskSearch').value), f = state.taskFilter = $('#taskFilter').value;
    $('#taskPanel').innerHTML = taskTable(state.tasks.filter(t => (!f || (t.status === 'Concluída') === (f === 'done')) && plain(`${t.title} ${t.owner} ${pm[t.processId] || ''}`).includes(q)).sort((a, b) => (a.dueDate || '9').localeCompare(b.dueDate || '9')));
    bindTaskState(); bindProcessLinks();
  };
  $('#taskFilter').value = state.taskFilter ?? 'open';
  $('#taskSearch').oninput = draw; $('#taskFilter').onchange = draw; draw();
  $('#calendarFile').onclick = () => downloadCalendar(dueItems());
  if ($('#newTask')) $('#newTask').onclick = () => openTaskForm();
}
function taskTable(items) {
  if (!items.length) return '<div class="empty">Nenhuma tarefa nesta lista.</div>';
  const pm = Object.fromEntries(state.processes.map(p => [p.id, p.title])), today = todayIso(), write = canWrite();
  const row = t => {
    const done = t.status === 'Concluída', late = !done && t.dueDate && t.dueDate < today, tone = { Crítica: 'high', Alta: 'high', Média: 'mid' }[t.priority] || '';
    return `<tr><td>${write ? `<button class="action-link task-edit" data-id="${esc(t.id)}">${esc(t.title)}</button>` : `<strong>${esc(t.title)}</strong>`}<small>${esc(t.owner || '')}</small></td><td>${caseLink(t.processId, pm[t.processId])}</td><td>${late ? `<span class="danger-text">${date(t.dueDate)}, vencida</span>` : date(t.dueDate)}</td><td><span class="badge ${tone}">${esc(t.priority)}</span></td><td>${write ? `<button class="secondary task-state" data-id="${esc(t.id)}" data-status="${done ? 'Pendente' : 'Concluída'}">${done ? 'Reabrir' : 'Concluir'}</button>` : ''}</td></tr>`;
  };
  return `<div class="table-wrap"><table><thead><tr><th>Tarefa</th><th>Processo</th><th>Prazo</th><th>Prioridade</th><th></th></tr></thead><tbody>${items.map(row).join('')}</tbody></table></div>`;
}
function openTaskForm(t = null, processId = t?.processId || '', day = '') {
  const keyOf = onceKeys();
  openModal(t ? 'Editar tarefa' : 'Nova tarefa', `<div class="form-grid"><label class="wide">Descrição<input name="title" value="${esc(t?.title || '')}" minlength="3" maxlength="220" required></label><label>Prazo<input name="dueDate" type="date" value="${esc(t?.dueDate || day)}"></label><label>Prioridade<select name="priority">${['Baixa', 'Média', 'Alta', 'Crítica'].map(v => `<option ${(t?.priority || 'Média') === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label>Processo<select name="processId"><option value="">Sem vínculo</option>${processOptions(processId)}</select></label><label>Responsável<input name="owner" value="${esc(t?.owner || '')}"></label></div>`, async fd => {
    const row = Object.fromEntries(fd);
    if (t) await api(`/api/tasks/${t.id}`, { method: 'PATCH', body: JSON.stringify(row) }); else await postOnce('/api/tasks', row, keyOf);
    toast(t ? 'Tarefa atualizada.' : 'Tarefa criada.'); await refreshView();
  });
}

// ---------- Contatos do site ----------
// ".invalid" é domínio reservado para teste (RFC 2606): nenhum cliente real escreve dele.
const isTestLead = l => /\.invalid$/i.test(String(l.email || '').trim());
async function renderLeads() {
  const { leads } = await api('/api/leads'), real = leads.filter(l => !isTestLead(l)), tests = leads.filter(isTestLead);
  const table = list => `<div class="table-wrap"><table><thead><tr><th>Recebido em</th><th>Nome</th><th>Contato</th><th>Área</th><th>Prazo</th><th>Situação</th><th></th></tr></thead><tbody>${list.map(l => `<tr><td>${esc(new Date(l.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}</td><td><strong>${esc(l.name)}</strong><br><small>${esc(l.organization || l.profileType)}</small></td><td>${esc(l.phone || '—')}<br><small>${esc(l.email)}</small></td><td>${esc(l.area)}</td><td>${date(l.deadlineDate)}</td><td><span class="badge">${esc(l.status)}</span></td><td><button class="action-link lead-open" data-id="${esc(l.id)}">Abrir</button></td></tr>`).join('')}</tbody></table></div>`;
  content.innerHTML = `<div class="toolbar"><p class="muted">${qty(real.length, 'contato')}, do mais recente ao mais antigo.</p></div><div class="panel">${real.length ? table(real) : '<div class="empty">Nenhum contato recebido. Eles chegam pelo formulário do site.</div>'}</div>${tests.length ? `<details class="panel"><summary>Testes do sistema (${tests.length})</summary>${table(tests)}</details>` : ''}`;
  $$('.lead-open').forEach(b => { b.onclick = () => openLead(leads.find(l => l.id === b.dataset.id)); });
}
function openLead(l) {
  const role = state.session?.role, converted = Boolean(l.convertedClientId), edit = canWrite() && !converted, whats = whatsappLink(l.phone, `Olá, ${l.name}. Aqui é do escritório Brito Peovezan. Recebemos seu contato pelo site.`);
  openModal(l.name, `<p>${esc([l.organization, l.profileType, l.area].filter(Boolean).join(' · '))}</p><p><strong>Telefone:</strong> ${esc(l.phone || '—')}<br><strong>E-mail:</strong> ${esc(l.email || '—')}<br><strong>Prefere:</strong> ${esc(l.preferredChannel || '—')}</p><p><strong>Urgência:</strong> ${esc(l.urgency || '—')}${l.deadlineDate ? ` · prazo informado: ${date(l.deadlineDate)}` : ''}</p>${converted ? '<p><span class="badge low">Já é cliente</span></p>' : ''}<div class="quick">${whats ? `<a class="secondary button" href="${esc(whats)}" target="_blank" rel="noopener noreferrer">Abrir no WhatsApp</a>` : ''}${edit && role !== 'assistant' ? '<button type="button" class="secondary" id="leadConvert">Transformar em cliente</button>' : ''}</div>${edit ? `<div class="form-grid"><label>Situação<select name="status">${LEAD_STEPS.map(s => `<option ${s === l.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label><label>Responsável<input name="owner" value="${esc(l.owner || '')}"></label></div>` : ''}`, edit ? async fd => { await api(`/api/leads/${l.id}`, { method: 'PATCH', body: JSON.stringify(Object.fromEntries(fd)) }); toast('Contato atualizado.'); await refreshView(); } : null);
  if ($('#leadConvert')) $('#leadConvert').onclick = act(async () => { if (!confirm(`Cadastrar ${l.organization || l.name} como cliente? Faça antes a verificação de conflito de interesses.`)) return; await api(`/api/leads/${l.id}/convert`, { method: 'POST', body: '{}' }); toast('Cliente criado a partir do contato.'); modal.close(); await refreshView(); });
}

// ---------- Documentos ----------
const FILE_SIGNATURES = { pdf: [0x25, 0x50, 0x44, 0x46], docx: [0x50, 0x4b], xlsx: [0x50, 0x4b], png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8], jpeg: [0xff, 0xd8] };
function openDocumentForm() {
  const keys = new Map();
  openModal('Enviar documentos', `<div class="form-grid"><label class="wide">Arquivos<input name="file" type="file" multiple accept=".pdf,.docx,.xlsx,.txt,.jpg,.jpeg,.png" required></label><label class="wide">Processo<select name="processId"><option value="">Sem vínculo</option>${processOptions()}</select></label><p class="muted wide">PDF, Word, Excel, TXT, JPG e PNG, até 10 MB cada.</p></div>`, async fd => {
    const files = fd.getAll('file').filter(f => f.size); if (!files.length) throw new Error('Selecione um arquivo.');
    for (const f of files) {
      if (f.size > 10 * 1024 * 1024) throw new Error(`"${f.name}" passa de 10 MB.`);
      const sign = FILE_SIGNATURES[f.name.toLowerCase().split('.').pop()], head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
      if (sign && !sign.every((b, i) => head[i] === b)) throw new Error(`"${f.name}" não é um arquivo desse tipo ou está danificado.`);
    }
    let repeated = 0;
    for (const f of files) {
      const id = `${f.name}|${f.size}|${f.lastModified}|${fd.get('processId')}`; if (!keys.has(id)) keys.set(id, crypto.randomUUID());
      const r = await api('/api/documents', { method: 'POST', headers: { 'Idempotency-Key': keys.get(id) }, body: JSON.stringify({ name: f.name, processId: fd.get('processId'), mimeType: mimeForFile(f), contentBase64: await fileToBase64(f) }) });
      if (r.duplicate) repeated += 1;
    }
    toast(`${qty(files.length - repeated, 'documento guardado', 'documentos guardados')}.${repeated ? ` ${qty(repeated, 'já existia', 'já existiam')} na Central.` : ''}`); await refreshView();
  }, 'Enviar');
}

// ---------- Usuários e senha ----------
async function renderUsers() {
  state.users = (await api('/api/users')).users;
  content.innerHTML = `<div class="toolbar"><p class="muted">Cada pessoa entra com o próprio usuário.</p><button id="newUser" class="primary">Novo usuário</button></div><div class="panel"><div class="table-wrap"><table><thead><tr><th>Usuário</th><th>Nome</th><th>Perfil</th><th>Situação</th><th></th></tr></thead><tbody>${state.users.map(u => `<tr><td><strong>${esc(u.username)}</strong></td><td>${esc(u.name)}</td><td>${esc(ROLE_NAMES[u.role] || u.role)}</td><td>${u.active === false ? 'Inativo' : 'Ativo'}</td><td>${u.id === state.session?.id ? '<small>você</small>' : `<div class="toolbar-actions"><button class="secondary user-password" data-id="${esc(u.id)}">Nova senha</button><button class="secondary user-out" data-id="${esc(u.id)}">Desconectar</button></div>`}</td></tr>`).join('')}</tbody></table></div></div>`;
  $('#newUser').onclick = openUserForm;
  const who = b => state.users.find(u => u.id === b.dataset.id);
  $$('.user-password').forEach(b => { b.onclick = () => { const u = who(b); openModal(`Nova senha para ${u.name}`, '<label>Senha temporária<input name="newPassword" type="password" minlength="14" autocomplete="new-password" required></label><p class="muted">Pelo menos 14 caracteres. A pessoa é desconectada e entra com a senha nova.</p>', async fd => { await api(`/api/users/${encodeURIComponent(u.id)}/reset-password`, { method: 'POST', body: JSON.stringify({ newPassword: fd.get('newPassword') }) }); toast('Senha trocada.'); }, 'Trocar senha'); }; });
  $$('.user-out').forEach(b => { b.onclick = act(async () => { const u = who(b); if (!confirm(`Desconectar ${u.name} de todos os aparelhos?`)) return; await api(`/api/users/${encodeURIComponent(u.id)}/revoke-sessions`, { method: 'POST' }); toast(`${u.name} foi desconectado(a).`); }); });
}
function openOwnPassword() {
  openModal('Trocar minha senha', '<div class="form-grid"><label class="wide">Senha atual<input name="currentPassword" type="password" autocomplete="current-password" required></label><label>Nova senha<input name="newPassword" type="password" minlength="14" autocomplete="new-password" required></label><label>Repita a nova senha<input name="again" type="password" minlength="14" autocomplete="new-password" required></label></div><p class="muted">Pelo menos 14 caracteres. Você vai entrar de novo em seguida.</p>', async fd => {
    if (fd.get('newPassword') !== fd.get('again')) throw new Error('As duas senhas novas não são iguais.');
    await api('/api/users/me/password', { method: 'PATCH', body: JSON.stringify({ currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') }) });
    showBaseLogin('Senha trocada. Entre com a senha nova.');
  }, 'Trocar senha');
}
