// Navegação, tela Hoje e cadastros editáveis. Anexado por último ao app.js: as funções daqui substituem as de mesmo nome.
const ROLE_NAMES = { admin: 'Administrador(a)', lawyer: 'Advogado(a)', assistant: 'Assistente', auditor: 'Auditor(a)' };
const LEAD_STEPS = ['Novo', 'Triagem pendente', 'Em análise', 'Conflito verificado', 'Encaminhado', 'Não convertido', 'Encerrado'];
const canWrite = () => state.session?.role !== 'auditor';
const refreshView = () => navigate(state.view, { keep: true });

function toast(msg) {
  const t = $('#toast');
  // O modal fica acima de tudo: dentro dele o aviso precisa morar no próprio modal.
  (modal.open ? modal : document.body).append(t);
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t.timer); t.timer = setTimeout(() => t.classList.remove('show'), 5000);
}

async function api(path, options = {}) {
  let res, data = {};
  try { res = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } }); }
  catch { throw new Error('Sem conexão com a Central. Confira a internet e tente de novo.'); }
  try { data = await res.json(); } catch { /* resposta sem corpo */ }
  const error = (message, handled) => Object.assign(new Error(message), { status: res.status, data, handled });
  if (res.status === 401 && path !== '/api/login' && data.error !== 'Senha atual inválida.') { showBaseLogin('Sessão expirada. Entre novamente.'); throw error('Sessão expirada.', true); }
  if (res.status === 403 && data.mfaEnrollmentRequired) { showAccessSetup(); throw error('Verificação de acesso pendente.', true); }
  if (!res.ok) throw error(data.error || `Erro ${res.status}`);
  return data;
}

function showBaseLogin(message = '') {
  if (modal.open) modal.close();
  hideAccessView(); $('#appView').classList.add('hidden'); $('#loginView').classList.remove('hidden');
  $('#loginForm').reset(); content.innerHTML = '';
  Object.assign(state, { session: null, clients: [], processes: [], tasks: [], documents: [], users: [], djenQueue: [], djenTexts: null, djenError: '' });
  $('#loginError').textContent = message; authFlow.username = ''; authFlow.password = '';
}
function showLogin() { history.replaceState(null, '', location.pathname); showBaseLogin(); }

function applyAccess() {
  const role = state.session?.role || '';
  $('[data-view=users]').classList.toggle('hidden', role !== 'admin');
  for (const view of ['audit', 'finance']) $(`[data-view=${view}]`).classList.toggle('hidden', role === 'assistant');
  $('#userRole').textContent = state.session ? `${state.session.name} · ${ROLE_NAMES[role] || role}` : '';
}

const VIEWS = {
  dashboard: ['Hoje', () => renderDashboard()], djen: ['Intimações', () => renderDjen()], tasks: ['Tarefas e prazos', () => renderTasks()], processes: ['Processos', () => renderProcesses()],
  clients: ['Clientes', () => renderClients()], atendimento: ['Atendimento', () => renderAtendimento()], agreements: ['Acordos', () => renderAgreements()], executions: ['Execuções', () => renderExecutions()],
  rotina: ['Rotina', () => renderRotina()], finance: ['Financeiro', () => renderFinance()], documents: ['Documentos', () => renderDocuments()], leads: ['Contatos do site', () => renderLeads()],
  reports: ['Relatórios', () => renderReports()], preventive: ['Trabalhista preventivo', () => renderPreventive()], evidence: ['Evidências', () => renderEvidence()],
  integrations: ['Integrações e IA', () => renderIntegrations()], audit: ['Auditoria', () => renderAudit()], users: ['Usuários', () => renderUsers()]
};
const menu = open => { $('.sidebar').classList.toggle('open', open); $('#menuShade').hidden = !open; };

let navTurn = 0, navLast = Promise.resolve(), navStarted = false;
async function navigate(view, { keep = false } = {}) {
  // No primeiro carregamento vale o endereço: atualizar a página não volta para o início.
  const asked = location.hash.slice(1);
  if (!navStarted && view === 'dashboard' && VIEWS[asked]) view = asked;
  navStarted = true;
  if (!VIEWS[view]) view = 'dashboard';
  const turn = ++navTurn;
  state.view = view;
  $$('[data-view],[data-go]').forEach(b => { const on = (b.dataset.view || b.dataset.go) === view; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('#navMore').open ||= Boolean($(`#navMore [data-view=${view}]`));
  menu(false);
  $('#pageTitle').textContent = VIEWS[view][0];
  if (location.hash !== `#${view}`) history[asked ? 'pushState' : 'replaceState'](null, '', `#${view}`);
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
addEventListener('popstate', () => { if (!state.session) return; const v = location.hash.slice(1); if (modal.open) modal.close(); navigate(VIEWS[v] ? v : 'dashboard'); });
document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) navigate(b.dataset.go); });
$('#menuOpen').onclick = () => menu(true);
$('#menuShade').onclick = () => menu(false);
$('#ownPassword').onclick = () => { menu(false); openOwnPassword(); };

// Ação de botão fora de formulário: trava durante o envio e mostra o erro.
const act = fn => async event => { const b = event.currentTarget; b.disabled = true; try { await fn(b); } catch (error) { if (!error.handled) toast(error.message); } finally { b.disabled = false; } };

function openModal(title, body, onSubmit, submitLabel = 'Salvar', showFooter = true) {
  $('#modalBody').innerHTML = `<div class="modal-head"><h3 id="modalTitle">${esc(title)}</h3><button type="button" id="closeModal" class="secondary">Fechar</button></div><div class="modal-content">${body}</div><p class="error modal-error" id="modalError" role="alert"></p>${showFooter && onSubmit ? `<div class="modal-actions"><button type="button" id="cancelModal" class="secondary">Cancelar</button><button type="submit" class="primary">${esc(submitLabel)}</button></div>` : ''}`;
  modal.setAttribute('aria-labelledby', 'modalTitle');
  const form = $('#modalForm'); let dirty = false;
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
    try { await onSubmit(new FormData(form)); if ($('#modalTitle') === turn) modal.close(); }
    catch (error) { if (!error.handled && $('#modalError')) $('#modalError').textContent = error.message; }
    finally { if (btn) btn.disabled = false; }
  };
  if (!modal.open) modal.showModal();
  if (matchMedia('(pointer:fine)').matches) form.querySelector('.modal-content :is(input,select,textarea):not([type=hidden])')?.focus();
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
    ...state.processes.filter(p => p.status !== 'Encerrado' && p.nextDeadline).map(p => ({ kind: 'process', id: p.id, date: p.nextDeadline, title: `Prazo do processo: ${p.title}`, processId: p.id, note: p.nextAction || 'Próxima providência não informada' }))]
    .sort((a, b) => a.date.localeCompare(b.date));
}
function dueCard(x, today) {
  const n = daysBetween(today, x.date), when = n < 0 ? `venceu há ${-n} dia(s)` : n === 0 ? 'vence hoje' : n === 1 ? 'vence amanhã' : `em ${n} dias`;
  return `<div class="list-item due-item"><div><strong>${esc(x.title)}</strong><small><span class="badge ${n < 0 ? 'high' : n < 2 ? 'mid' : 'low'}">${when}</span> ${date(x.date)} · ${esc(x.note)}</small></div><div class="toolbar-actions">${x.kind === 'task' && canWrite() ? `<button class="primary task-state" data-id="${esc(x.id)}" data-status="Concluída">Concluir</button>` : ''}${x.processId ? `<button class="secondary process-open" data-id="${esc(x.processId)}">Abrir processo</button>` : ''}</div></div>`;
}
function bindTaskState() {
  $$('.task-state').forEach(b => { b.onclick = act(async () => { await api(`/api/tasks/${b.dataset.id}`, { method: 'PATCH', body: JSON.stringify({ status: b.dataset.status }) }); toast(b.dataset.status === 'Concluída' ? 'Tarefa concluída. Para desfazer, abra Tarefas e prazos › Concluídas.' : 'Tarefa reaberta.'); await refreshView(); }); });
}

async function renderDashboard() {
  const role = state.session?.role;
  const [, finance, leads] = await Promise.all([refreshCore(), role === 'assistant' ? null : api('/api/finance').catch(() => null), api('/api/leads').catch(() => null)]);
  const today = todayIso(), items = dueItems(), late = items.filter(x => x.date <= today), soon = items.filter(x => x.date > today && daysBetween(today, x.date) <= 7);
  const overdue = finance ? overdueByClient(finance.entries, today) : [], fresh = (leads?.leads || []).filter(l => l.status === 'Novo' && !isTestLead(l)).length, active = state.processes.filter(p => p.status !== 'Encerrado');
  const row = (text, view, label) => `<div class="list-item due-item"><strong>${text}</strong><div class="toolbar-actions"><button class="secondary" data-go="${view}">${label}</button></div></div>`;
  const others = [overdue.length && row(`Honorários vencidos: ${money(overdue.reduce((s, g) => s + g.total, 0))} de ${overdue.length} cliente(s)`, 'rotina', 'Cobrar'), fresh && row(`${fresh} contato(s) novo(s) do site`, 'leads', 'Atender')].filter(Boolean).join('');
  const start = !state.processes.length && canWrite() ? `<div class="panel"><h3>Comece por aqui</h3><p class="muted">Traga clientes e processos de uma vez pela planilha do escritório. Os outros podem ser cadastrados enquanto você revisa as intimações.</p><div class="quick"><button class="primary" id="startImport">Importar planilha</button><button class="secondary" data-go="djen">Abrir intimações</button></div></div>` : '';
  content.innerHTML = `${start}${canWrite() ? `<div class="quick"><button class="primary" id="quickPub">Colar publicação</button><button class="secondary" id="quickTask">Nova tarefa</button><button class="secondary" id="quickProcess">Novo processo</button><button class="secondary" id="quickClient">Novo cliente</button></div>` : ''}
    <div class="panel"><h3>Vencidos e de hoje (${late.length})</h3><div class="list">${late.map(x => dueCard(x, today)).join('') || '<div class="empty">Nada vencido nem para hoje no que está cadastrado.</div>'}</div></div>
    <div class="panel"><div class="toolbar"><h3>Próximos 7 dias (${soon.length})</h3>${items.length ? '<button class="secondary" id="calendarFile">Levar prazos para a agenda</button>' : ''}</div><div class="list">${soon.map(x => dueCard(x, today)).join('') || '<div class="empty">Nenhum prazo cadastrado para os próximos dias.</div>'}</div></div>
    ${others ? `<div class="panel"><h3>Também pede atenção</h3><div class="list">${others}</div></div>` : ''}
    <p class="muted">${active.length} processo(s) ativo(s) · ${active.filter(p => ['Alto', 'Médio-alto'].includes(p.risk)).length} de risco elevado · ${state.tasks.filter(t => t.status !== 'Concluída').length} tarefa(s) aberta(s) · ${state.clients.filter(c => c.status !== 'Inativo').length} cliente(s) ativo(s)</p>`;
  bindProcessLinks(); bindTaskState();
  if ($('#quickPub')) { $('#quickPub').onclick = openPublication; $('#quickTask').onclick = () => openTaskForm(); $('#quickProcess').onclick = () => openProcessForm(); $('#quickClient').onclick = () => openClientForm(); }
  if ($('#startImport')) $('#startImport').onclick = openImport;
  if ($('#calendarFile')) $('#calendarFile').onclick = () => downloadCalendar(items);
}

function downloadCalendar(items) {
  const today = todayIso(), next = items.filter(x => x.date >= today);
  if (!next.length) return toast('Não há prazo futuro para levar.');
  const url = URL.createObjectURL(new Blob([calendarFile(next.map(x => ({ id: `${x.kind}-${x.id}`, date: x.date, title: x.title, note: `${x.note}\nConfira o prazo nos autos.` })))], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'prazos-central.ics' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast(`${next.length} prazo(s) no arquivo. Abra-o para incluir na agenda. Mudanças futuras exigem baixar de novo.`);
}

// ---------- Clientes ----------
async function renderClients() {
  await refreshCore();
  content.innerHTML = `<div class="toolbar"><input id="clientSearch" class="search" type="search" aria-label="Buscar cliente" placeholder="Nome, contato, e-mail ou telefone">${canWrite() ? '<div class="toolbar-actions"><button id="importSheet" class="secondary">Importar planilha</button><button id="newClient" class="primary">Novo cliente</button></div>' : ''}</div><div class="panel" id="clientPanel"></div>`;
  const draw = () => {
    const q = plain($('#clientSearch').value), phone = onlyDigits($('#clientSearch').value);
    $('#clientPanel').innerHTML = clientTable(state.clients.filter(c => plain(`${c.name} ${c.contact} ${c.email}`).includes(q) || (phone.length > 3 && onlyDigits(c.phone).includes(phone))));
    $$('.client-edit').forEach(b => { b.onclick = () => openClientForm(state.clients.find(c => c.id === b.dataset.id)); });
  };
  $('#clientSearch').oninput = draw; draw();
  if ($('#newClient')) { $('#newClient').onclick = () => openClientForm(); $('#importSheet').onclick = openImport; }
}
function clientTable(items) {
  if (!items.length) return '<div class="empty">Nenhum cliente encontrado.</div>';
  const count = id => state.processes.filter(p => p.clientId === id && p.status !== 'Encerrado').length;
  return `<div class="table-wrap"><table><thead><tr><th>Cliente</th><th>Tipo</th><th>Contato</th><th>Processos ativos</th><th>Situação</th><th></th></tr></thead><tbody>${items.map(c => `<tr><td><strong>${esc(c.name)}</strong><br><small>${esc(c.email)}</small></td><td>${esc(c.type)}</td><td>${esc([c.contact, c.phone].filter(Boolean).join(' · ') || '—')}</td><td>${count(c.id)}</td><td><span class="badge">${esc(c.status)}</span></td><td>${canWrite() ? `<button class="action-link client-edit" data-id="${esc(c.id)}">Editar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}
function openClientForm(c = null) {
  const keyOf = onceKeys(), types = ['Empresa', 'Pessoa física'], isPerson = plain(c?.type) === 'pessoa fisica';
  openModal(c ? 'Editar cliente' : 'Novo cliente', `<div class="form-grid"><label class="wide">Nome<input name="name" value="${esc(c?.name || '')}" maxlength="160" required></label><label>Tipo<select name="type">${types.map((t, i) => `<option ${Boolean(i) === isPerson ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Contato<input name="contact" value="${esc(c?.contact || '')}"></label><label>E-mail<input name="email" type="email" value="${esc(c?.email || '')}"></label><label>Telefone com DDD<input name="phone" type="tel" value="${esc(c?.phone || '')}"></label>${c ? `<label>Situação<select name="status">${['Ativo', 'Inativo'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>` : ''}</div>`, async fd => {
    const row = Object.fromEntries(fd), same = state.clients.find(x => x.id !== c?.id && plain(x.name) === plain(row.name));
    if (same && !confirm(`Já existe o cliente "${same.name}". Salvar mesmo assim?`)) throw new Error('Nada foi salvo.');
    if (c) await api(`/api/clients/${c.id}`, { method: 'PATCH', body: JSON.stringify(row) }); else await postOnce('/api/clients', row, keyOf);
    toast(c ? 'Cliente atualizado.' : 'Cliente cadastrado.'); await refreshView();
  });
}

function openImport() {
  const keyOf = onceKeys(); let plan = null;
  openModal('Importar planilha', `<p>Copie na planilha do escritório a aba <strong>Processos</strong> inteira, com a linha de títulos, e cole abaixo. Também vale uma lista só de clientes.</p><div class="form-grid"><label class="wide">Colar aqui<textarea id="importText" rows="6" placeholder="Cliente, Nº Processo, Área…"></textarea></label><label class="wide">Ou arquivo CSV<input type="file" id="importFile" accept=".csv,.tsv,.txt,text/csv"></label></div><p class="muted">A planilha não é alterada. Cliente e processo que já existem não são repetidos nem atualizados.</p><p><button type="button" class="secondary" id="importRead">Conferir antes de importar</button></p><div id="importPlan"></div>`, async () => {
    if (!plan) throw new Error('Toque em "Conferir antes de importar" primeiro.');
    const news = plan.rows.filter(r => r.state === 'novo'), total = plan.newClients.length + news.length;
    if (!total) throw new Error('Não há nada novo para importar.');
    const ids = new Map(plan.known); let done = 0;
    const step = () => { done += 1; $('#importPlan').textContent = `Importando ${done} de ${total}. Mantenha esta tela aberta.`; };
    // Se a conexão cair, confirmar de novo não duplica: cada linha tem sua chave.
    try {
      for (const { key, client } of plan.newClients) { const r = await postOnce('/api/clients', client, keyOf); ids.set(key, r.client.id); step(); }
      for (const r of news) { await postOnce('/api/processes', { ...r.process, clientId: ids.get(r.clientKey) }, keyOf); step(); }
    } catch (error) { throw Object.assign(new Error(`Parou em ${done} de ${total}. ${error.message} Toque em Importar para continuar de onde parou.`), { handled: error.handled }); }
    toast(`${plan.newClients.length} cliente(s) e ${news.length} processo(s) importados.`); await refreshView();
  }, 'Importar');
  const text = $('#importText'), out = $('#importPlan');
  text.oninput = () => { plan = null; out.innerHTML = ''; };
  $('#importFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; const bytes = await f.arrayBuffer(); let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { t = new TextDecoder('windows-1252').decode(bytes); } text.value = t; plan = null; $('#importRead').click(); };
  $('#importRead').onclick = act(async () => {
    out.innerHTML = ''; await refreshCore();
    try { plan = planImport(text.value, state); } catch (error) { plan = null; out.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
    const by = s => plan.rows.filter(r => r.state === s), list = (title, rows, note) => rows.length ? `<h4>${title} (${rows.length})</h4><ul>${rows.slice(0, 30).map(r => `<li>${esc(r.label)}${note(r) ? ` <small>· ${esc(note(r))}</small>` : ''}</li>`).join('')}${rows.length > 30 ? `<li>e mais ${rows.length - 30}</li>` : ''}</ul>` : '';
    out.innerHTML = `${list('Clientes novos', plan.newClients.map(c => ({ label: c.client.name })), () => '')}${list('Processos novos', by('novo'), r => r.warn)}${list('Já cadastrados, ficam como estão', by('existe'), () => '')}${list('Não entram', by('fora'), r => `linha ${r.line}: ${r.why}`)}` || '<p>Nada novo nesta planilha.</p>';
  });
}

// ---------- Processos ----------
async function renderProcesses() {
  await refreshCore();
  content.innerHTML = `<div class="toolbar"><div class="toolbar-actions grow"><input id="processSearch" class="search" type="search" aria-label="Buscar processo" placeholder="Processo, cliente ou número"><select id="processFilter" class="filter" aria-label="Situação"><option value="on">Ativos</option><option value="off">Encerrados</option><option value="">Todos</option></select></div>${canWrite() ? '<div class="toolbar-actions"><button id="importSheet" class="secondary">Importar planilha</button><button id="newProcess" class="primary">Novo processo</button></div>' : ''}</div><div class="panel" id="processPanel"></div>`;
  const draw = () => {
    const raw = $('#processSearch').value, q = plain(raw), n = onlyDigits(raw), f = $('#processFilter').value;
    $('#processPanel').innerHTML = processTable(state.processes.filter(p => (!f || (p.status === 'Encerrado') === (f === 'off')) && (plain(`${p.title} ${p.clientName}`).includes(q) || (n.length > 3 && onlyDigits(p.number).includes(n)))));
    bindProcessLinks();
  };
  $('#processSearch').oninput = draw; $('#processFilter').onchange = draw; draw();
  if ($('#newProcess')) { $('#newProcess').onclick = () => openProcessForm(); $('#importSheet').onclick = openImport; }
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
  // Sem escolha automática: o primeiro da lista ia junto quando ninguém reparava.
  const select = $('#modalForm [name=clientId]'), list = names.map(n => `<option value="${esc(n)}"></option>`).join('');
  select.required = false; select.prepend(new Option('Escolha', '', true, true));
  select.closest('label').insertAdjacentHTML('afterend', `<label>Ou cliente novo<input name="newClient" list="partyNames" maxlength="160" autocomplete="off" placeholder="${names.length ? 'Toque para ver as partes' : 'Nome'}"><datalist id="partyNames">${list}</datalist></label><label>Tipo do cliente novo<select name="newType"><option>Pessoa física</option><option>Empresa</option></select></label>`);
}
async function openProcess(id) {
  try {
    await refreshCore();
    const [{ process: p, client }, { documents }] = await Promise.all([api(`/api/processes/${id}`), api(`/api/documents?processId=${encodeURIComponent(id)}`)]);
    const tasks = state.tasks.filter(t => t.processId === id && t.status !== 'Concluída').sort((a, b) => (a.dueDate || '9').localeCompare(b.dueDate || '9')), write = canWrite(), audit = state.session?.role !== 'assistant';
    const memory = [['Fatos', p.facts], ['Nossa tese', p.ourThesis], ['Tese adversária', p.opposingThesis], ['Provas', p.evidence], ['Estratégia', p.strategy]].filter(x => x[1]);
    openModal(p.title, `<div class="quick">${write ? '<button type="button" class="primary" id="editProcess">Editar</button><button type="button" class="secondary" id="processTask">Nova tarefa</button>' : ''}${cnjCheck(p.number) ? '<button type="button" class="secondary" id="processMoves">Ver andamentos no CNJ</button>' : ''}<button type="button" class="secondary" id="processCase">Documentos do caso</button>${audit ? '<button type="button" class="secondary" id="auditProcess">Auditar</button>' : ''}</div><div id="movesOut"></div>
      <div class="grid detail-grid"><div class="panel"><p class="eyebrow">DADOS</p><p><strong>${esc(client?.name || '—')}</strong><br>${esc(p.number || 'Sem número')}${p.number ? ' <button type="button" class="action-link" id="copyNumber">Copiar</button>' : ''}</p><p><span class="badge ${riskClass(p.risk)}">Risco ${esc(p.risk)}</span> <span class="badge">${esc(p.status)}</span></p><p>${esc(p.area)} · ${esc(p.stage)}${p.owner ? `<br>Responsável: ${esc(p.owner)}` : ''}</p><p><strong>Prazo:</strong> ${date(p.nextDeadline)}<br><strong>Próxima ação:</strong> ${esc(p.nextAction || '—')}</p>${p.requestedValue == null && p.agreementInitial == null && p.agreementCeiling == null ? '' : `<p><strong>Valor pedido:</strong> ${money(p.requestedValue)}<br><strong>Proposta inicial:</strong> ${money(p.agreementInitial)}<br><strong>Teto:</strong> ${money(p.agreementCeiling)}</p>`}</div>
      <div class="panel"><p class="eyebrow">TAREFAS ABERTAS (${tasks.length})</p>${tasks.map(t => `<p><strong>${esc(t.title)}</strong><br><small>${date(t.dueDate)} · ${esc(t.priority)}</small></p>`).join('') || '<p class="muted">Nenhuma.</p>'}<p class="eyebrow">DOCUMENTOS (${documents.length})</p>${documents.slice(0, 8).map(d => `<p><a href="/api/documents/${esc(d.id)}/content">${esc(d.name)}</a></p>`).join('') || '<p class="muted">Nenhum.</p>'}</div></div>
      <div class="panel"><p class="eyebrow">MEMÓRIA DO PROCESSO</p>${memory.map(([k, v]) => `<p><strong>${k}</strong></p><div class="memory">${esc(v)}</div>`).join('') || '<p class="muted">Nada registrado. Use Editar para anotar fatos, tese e estratégia.</p>'}</div>`, null, null, false);
    if (write) {
      $('#editProcess').onclick = () => openModal('Editar processo', processStatus(p) + processFields(p), async fd => { if (fd.get('number') !== (p.number || '')) checkNumber(fd); await api(`/api/processes/${p.id}`, { method: 'PATCH', body: JSON.stringify(Object.fromEntries(fd)) }); toast('Processo atualizado.'); await refreshView(); }, 'Salvar alterações');
      $('#processTask').onclick = () => openTaskForm(null, p.id);
    }
    if ($('#copyNumber')) $('#copyNumber').onclick = act(async b => { await navigator.clipboard.writeText(p.number); b.textContent = 'Copiado'; });
    $('#processCase').onclick = () => { modal.close(); state.caseProcess = p.id; navigate('atendimento'); };
    if ($('#auditProcess')) $('#auditProcess').onclick = act(async () => { const r = await api(`/api/processes/${p.id}/audit`, { method: 'POST' }); showAuditResult(p, r.audit); });
    if ($('#processMoves')) $('#processMoves').onclick = act(async () => {
      const out = $('#movesOut'); out.innerHTML = '<p class="muted">Consultando o CNJ…</p>';
      try {
        const r = await api(`/api/processes/${p.id}/andamentos`);
        out.innerHTML = `<div class="panel"><h3>Andamentos no DataJud · ${esc(r.court)}</h3>${r.records.map(x => `<p><strong>${esc([x.degree, x.className, x.organ].filter(Boolean).join(' · '))}</strong><br><small>Base do CNJ atualizada em ${x.updatedAt ? date(dayInBrazil(x.updatedAt)) : 'data não informada'}</small></p><ul>${x.movements.map(m => `<li>${m.at ? date(dayInBrazil(m.at)) : 'sem data'}: ${esc(m.name)}${m.detail ? ` <small>(${esc(m.detail)})</small>` : ''}</li>`).join('')}</ul>`).join('') || '<p>O CNJ não tem este processo na base pública. Pode ser sigiloso, novo ou ainda não enviado pelo tribunal.</p>'}<p class="muted">A base do CNJ pode estar atrasada. Não serve para contar prazo nem substitui as intimações.</p></div>`;
      } catch (error) { out.innerHTML = `<p class="error">${esc(error.message)}</p>`; }
    });
  } catch (error) { if (!error.handled) toast(error.message); }
}

// ---------- Tarefas ----------
async function renderTasks() {
  await refreshCore();
  content.innerHTML = `<div class="toolbar"><div class="toolbar-actions grow"><input id="taskSearch" class="search" type="search" aria-label="Buscar tarefa" placeholder="Tarefa, processo ou responsável"><select id="taskFilter" class="filter" aria-label="Situação"><option value="open">Abertas</option><option value="done">Concluídas</option><option value="">Todas</option></select></div><div class="toolbar-actions"><button id="calendarFile" class="secondary">Levar para a agenda</button>${canWrite() ? '<button id="newTask" class="primary">Nova tarefa</button>' : ''}</div></div><div class="panel" id="taskPanel"></div>`;
  const pm = Object.fromEntries(state.processes.map(p => [p.id, `${p.title} ${p.clientName}`]));
  const draw = () => {
    const q = plain($('#taskSearch').value), f = state.taskFilter = $('#taskFilter').value;
    $('#taskPanel').innerHTML = taskTable(state.tasks.filter(t => (!f || (t.status === 'Concluída') === (f === 'done')) && plain(`${t.title} ${t.owner} ${pm[t.processId] || ''}`).includes(q)).sort((a, b) => (a.dueDate || '9').localeCompare(b.dueDate || '9')));
    bindTaskState(); $$('.task-edit').forEach(b => { b.onclick = () => openTaskForm(state.tasks.find(t => t.id === b.dataset.id)); });
  };
  $('#taskFilter').value = state.taskFilter ?? 'open';
  $('#taskSearch').oninput = draw; $('#taskFilter').onchange = draw; draw();
  $('#calendarFile').onclick = () => downloadCalendar(dueItems());
  if ($('#newTask')) $('#newTask').onclick = () => openTaskForm();
}
function taskTable(items) {
  if (!items.length) return '<div class="empty">Nenhuma tarefa nesta lista.</div>';
  const pm = Object.fromEntries(state.processes.map(p => [p.id, p.title])), today = todayIso();
  return `<div class="table-wrap"><table><thead><tr><th>Tarefa</th><th>Processo</th><th>Prioridade</th><th>Prazo</th><th>Situação</th><th></th></tr></thead><tbody>${items.map(t => { const done = t.status === 'Concluída'; return `<tr><td><strong>${esc(t.title)}</strong><br><small>${esc(t.owner || '')}</small></td><td>${esc(pm[t.processId] || '—')}</td><td><span class="badge ${['Crítica', 'Alta'].includes(t.priority) ? 'high' : t.priority === 'Média' ? 'mid' : 'low'}">${esc(t.priority)}</span></td><td>${date(t.dueDate)}${!done && t.dueDate && t.dueDate < today ? ' <span class="badge high">vencida</span>' : ''}</td><td>${esc(t.status)}</td><td>${canWrite() ? `<div class="toolbar-actions"><button class="${done ? 'secondary' : 'primary'} task-state" data-id="${esc(t.id)}" data-status="${done ? 'Pendente' : 'Concluída'}">${done ? 'Reabrir' : 'Concluir'}</button><button class="secondary task-edit" data-id="${esc(t.id)}">Editar</button></div>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`;
}
function openTaskForm(t = null, processId = t?.processId || '') {
  const keyOf = onceKeys();
  openModal(t ? 'Editar tarefa' : 'Nova tarefa', `<div class="form-grid"><label class="wide">Descrição<input name="title" value="${esc(t?.title || '')}" minlength="3" maxlength="220" required></label><label>Prazo<input name="dueDate" type="date" value="${esc(t?.dueDate || '')}"></label><label>Prioridade<select name="priority">${['Baixa', 'Média', 'Alta', 'Crítica'].map(v => `<option ${(t?.priority || 'Média') === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label>Processo<select name="processId"><option value="">Sem vínculo</option>${processOptions(processId)}</select></label><label>Responsável<input name="owner" value="${esc(t?.owner || '')}"></label></div>`, async fd => {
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
  content.innerHTML = `<div class="toolbar"><p class="muted">${real.length} contato(s), do mais recente ao mais antigo.</p></div><div class="panel">${real.length ? table(real) : '<div class="empty">Nenhum contato recebido. Eles chegam pelo formulário do site.</div>'}</div>${tests.length ? `<details class="panel"><summary>Testes do sistema (${tests.length})</summary>${table(tests)}</details>` : ''}`;
  $$('.lead-open').forEach(b => { b.onclick = () => openLead(leads.find(l => l.id === b.dataset.id)); });
}
function openLead(l) {
  const role = state.session?.role, converted = Boolean(l.convertedClientId), edit = canWrite() && !converted, whats = whatsappLink(l.phone, `Olá, ${l.name}. Aqui é do escritório Brito & Peovezan. Recebemos seu contato pelo site.`);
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
    toast(`${files.length - repeated} documento(s) guardado(s).${repeated ? ` ${repeated} já existia(m) e não foi repetido.` : ''}`); await refreshView();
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
