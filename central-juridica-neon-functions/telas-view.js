// Telas refeitas sobre as da v3.2: ficha do cliente, acordos, execuções, financeiro, documentos, relatórios,
// integrações, histórico, atendimento e prescrição. Anexado ao app.js por build.mjs, por último.
const caseLink = (id, title) => id ? `<button class="action-link process-open" data-id="${esc(id)}">${esc(title || 'Abrir processo')}</button>` : '—';
const sumOf = list => list.reduce((n, e) => n + Number(e.amount || 0), 0);
const settled = e => ['Recebido', 'Pago'].includes(e.status);
const docLinks = d => `<div class="toolbar-actions">${canView(d) ? `<a class="action-link" href="${docHref(d, true)}" target="_blank" rel="noopener noreferrer">Abrir</a>` : ''}<a class="action-link" href="${docHref(d)}">Baixar</a></div>`;
const optionList = (list, now) => list.map(v => `<option ${v === now ? 'selected' : ''}>${esc(v)}</option>`).join('');

// ---------- Ficha do cliente ----------
async function openClient(id) {
  const c = state.clients.find(x => x.id === id);
  if (!c) return;
  const entries = canSee('finance') ? (await api('/api/finance')).entries.filter(e => e.clientId === id && e.direction === 'Receita' && e.status !== 'Cancelado' && !settled(e)) : [];
  const today = todayIso(), late = entries.filter(e => e.dueDate && e.dueDate < today), cases = state.processes.filter(p => p.clientId === id), steps = nextSteps(cases, state.tasks), whats = whatsappLink(c.phone, `Olá, ${c.name}.`);
  const facts = [['Razão social', c.legalName], ['CNPJ', c.cnpj], ['Vigilância', c.watch ? `Ligada. Certidão trabalhista: ${c.laborCheckedAt ? `conferida em ${date(c.laborCheckedAt)}` : 'nunca conferida'}` : ''], ['Tipo', c.type], ['Contato', c.contact], ['Telefone', c.phone], ['E-mail', c.email], ['Situação', c.status], ['A receber', entries.length ? `${money(sumOf(entries))}${late.length ? `, sendo ${money(sumOf(late))} vencido` : ''}` : '']].filter(x => x[1]);
  openModal(c.name, `<dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <div class="quick">${whats ? `<a class="secondary button" href="${esc(whats)}" target="_blank" rel="noopener noreferrer">Abrir no WhatsApp</a>` : ''}${canWrite() ? '<button type="button" class="secondary" id="clientCase">Novo processo</button><button type="button" class="secondary" id="clientEdit">Editar cliente</button>' : ''}${canWrite() && c.cnpj ? '<button type="button" class="secondary" id="clientLabor">Conferir ações trabalhistas</button>' : ''}</div>
    <h4>Processos</h4><div class="list">${cases.map(p => `<div class="list-item toolbar"><div><strong>${esc(p.title)}</strong><br><small>${esc(p.status === 'Encerrado' ? 'Encerrado' : steps.get(p.id) ? `Próximo passo: ${steps.get(p.id).title}${steps.get(p.id).date ? `, ${date(steps.get(p.id).date)}` : ''}` : 'Sem próximo passo')}</small></div><button type="button" class="action-link process-open" data-id="${esc(p.id)}">Abrir processo</button></div>`).join('') || '<div class="empty">Nenhum processo deste cliente.</div>'}</div>`, null, null, false);
  bindProcessLinks();
  if ($('#clientLabor')) $('#clientLabor').onclick = () => openLaborCheck(id);
  if ($('#clientCase')) { $('#clientCase').onclick = () => openProcessForm({ clientId: id }); $('#clientEdit').onclick = () => openClientForm(c); }
}

// ---------- Acordos ----------
async function renderAgreements() {
  const [, { agreements: rows }] = await Promise.all([refreshCore(), api('/api/agreements')]), write = djenCan('admin', 'lawyer');
  const ceiling = id => state.processes.find(p => p.id === id)?.agreementCeiling;
  content.innerHTML = `<div class="toolbar"><p class="muted">Propostas feitas e recebidas em cada processo, da mais nova para a mais antiga.</p>${write ? '<button id="newAgreement" class="primary">Nova proposta</button>' : ''}</div><div class="panel">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Processo</th><th>Data</th><th>Movimento</th><th>Valor</th><th>Situação</th><th></th></tr></thead><tbody>${[...rows].sort((a, b) => String(b.occurredAt || '').localeCompare(String(a.occurredAt || ''))).map(a => `<tr><td>${caseLink(a.processId, a.processTitle)}</td><td>${date(a.occurredAt)}</td><td>${esc(a.direction)}</td><td>${money(a.amount)}${ceiling(a.processId) ? `<small>Teto: ${money(ceiling(a.processId))}</small>` : ''}</td><td><span class="badge ${a.status === 'Aceita' ? 'low' : a.status === 'Em negociação' ? 'mid' : ''}">${esc(a.status)}</span></td><td>${write ? `<button class="action-link agreement-edit" data-id="${esc(a.id)}">Atualizar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhuma proposta registrada.</div>'}</div>`;
  if (write) $('#newAgreement').onclick = () => openAgreementForm();
  $$('.agreement-edit').forEach(b => { b.onclick = () => openAgreementForm(rows.find(x => x.id === b.dataset.id)); });
  bindProcessLinks();
}

// ---------- Execuções ----------
async function renderExecutions() {
  const [, { executions: rows }] = await Promise.all([refreshCore(), api('/api/executions')]), write = canWrite(), today = todayIso();
  const over = x => ['Cumprida', 'Negativa', 'Cancelada'].includes(x.status), when = x => !x.reviewDate || over(x) ? date(x.reviewDate) : x.reviewDate < today ? `<span class="danger-text">${date(x.reviewDate)}, passou</span>` : date(x.reviewDate);
  const sorted = [...rows].sort((a, b) => over(a) - over(b) || (a.reviewDate || '9').localeCompare(b.reviewDate || '9'));
  content.innerHTML = `<div class="toolbar"><p class="muted">Controle de SISBAJUD, RENAJUD, INFOJUD, penhora e outras medidas. A Central não envia ordem a nenhum tribunal.</p>${write ? '<button id="newExecution" class="primary">Nova medida</button>' : ''}</div><div class="panel">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Processo</th><th>Medida</th><th>Situação</th><th>Pedida em</th><th>Rever em</th><th></th></tr></thead><tbody>${sorted.map(x => `<tr><td>${caseLink(x.processId, x.processTitle)}</td><td>${esc(x.measure)}${x.result ? `<small>${esc(x.result)}</small>` : ''}</td><td><span class="badge">${esc(x.status)}</span></td><td>${date(x.requestedAt)}</td><td>${when(x)}</td><td>${write ? `<button class="action-link execution-edit" data-id="${esc(x.id)}">Atualizar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhuma medida de execução registrada.</div>'}</div>`;
  if (write) $('#newExecution').onclick = () => openExecutionForm();
  $$('.execution-edit').forEach(b => { b.onclick = () => openExecutionForm(rows.find(x => x.id === b.dataset.id)); });
  bindProcessLinks();
}

// ---------- Financeiro ----------
async function renderFinance() {
  const [, { entries }] = await Promise.all([refreshCore(), api('/api/finance')]), today = todayIso(), month = today.slice(0, 7), write = canWrite();
  const live = entries.filter(e => e.status !== 'Cancelado'), income = e => e.direction === 'Receita', late = e => !settled(e) && e.dueDate && e.dueDate < today, open = live.filter(e => !settled(e)), paid = live.filter(e => settled(e) && String(e.settledAt || '').startsWith(month));
  const card = (label, list, note = '') => `<div class="stat-card"><span>${label}</span><strong>${money(sumOf(list))}</strong><small>${note || '&nbsp;'}</small></div>`, lateIn = open.filter(e => income(e) && late(e)), lateOut = open.filter(e => !income(e) && late(e));
  const fits = { open: e => e.status !== 'Cancelado' && !settled(e), late, done: settled, '': () => true };
  content.innerHTML = `<div class="grid stats four">${card('A receber', open.filter(income), lateIn.length ? `<span class="danger-text">${money(sumOf(lateIn))} vencido</span>` : 'nada vencido')}${card('A pagar', open.filter(e => !income(e)), lateOut.length ? `<span class="danger-text">${money(sumOf(lateOut))} vencido</span>` : 'nada vencido')}${card('Recebido neste mês', paid.filter(income))}${card('Pago neste mês', paid.filter(e => !income(e)))}</div>
    <div class="toolbar"><div class="toolbar-actions grow"><input id="moneySearch" class="search" type="search" aria-label="Buscar lançamento" placeholder="Cliente, processo ou descrição"><select id="moneyFilter" class="filter" aria-label="Situação"><option value="open">Em aberto</option><option value="late">Vencidos</option><option value="done">Recebidos e pagos</option><option value="">Todos</option></select></div>${write ? '<div class="toolbar-actions"><button class="secondary" id="moneySplit">Parcelar honorários</button><button id="newFinance" class="primary">Novo lançamento</button></div>' : ''}</div><div class="panel" id="moneyPanel"></div>`;
  const draw = () => {
    const q = plain($('#moneySearch').value), f = state.moneyFilter = $('#moneyFilter').value;
    const rows = entries.filter(e => fits[f](e) && plain(`${e.clientName || ''} ${e.processTitle || ''} ${e.category} ${e.description || ''}`).includes(q)).sort((a, b) => f === 'done' ? String(b.settledAt || '').localeCompare(String(a.settledAt || '')) : (a.dueDate || '9').localeCompare(b.dueDate || '9'));
    $('#moneyPanel').innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Lançamento</th><th>Cliente</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th></th></tr></thead><tbody>${rows.map(e => `<tr><td><strong>${esc(e.category)}</strong><small>${esc(e.description || e.direction)}</small></td><td>${esc(e.clientName || '—')}<small>${esc(e.processTitle || '')}</small></td><td>${late(e) ? `<span class="danger-text">${date(e.dueDate)}, vencido</span>` : date(e.dueDate)}</td><td>${income(e) ? '' : '−'}${money(e.amount)}</td><td><span class="badge ${settled(e) ? 'low' : ''}">${esc(e.status)}</span>${e.settledAt ? `<small>${date(e.settledAt)}</small>` : ''}</td><td>${write ? `<div class="toolbar-actions">${settled(e) || e.status === 'Cancelado' ? '' : `<button class="secondary money-done" data-id="${esc(e.id)}">${income(e) ? 'Recebi' : 'Paguei'}</button>`}<button class="action-link finance-edit" data-id="${esc(e.id)}">Editar</button></div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhum lançamento nesta lista.</div>';
    $$('.finance-edit').forEach(b => { b.onclick = () => openFinanceForm(entries.find(e => e.id === b.dataset.id)); });
    $$('.money-done').forEach(b => { b.onclick = () => openSettle(entries.find(e => e.id === b.dataset.id)); });
  };
  $('#moneyFilter').value = state.moneyFilter ?? 'open'; $('#moneySearch').oninput = draw; $('#moneyFilter').onchange = draw; draw();
  if (write) { $('#newFinance').onclick = () => openFinanceForm(); $('#moneySplit').onclick = openFeeSplit; }
}
function openSettle(e) {
  const income = e.direction === 'Receita';
  openModal(income ? 'Dar baixa no recebimento' : 'Dar baixa no pagamento', `<p>${esc(e.category)}, ${money(e.amount)}<br><span class="muted">${esc([e.clientName, e.processTitle].filter(Boolean).join(', '))}</span></p><label>${income ? 'Recebido em' : 'Pago em'}<input type="date" name="settledAt" value="${todayIso()}" max="${todayIso()}" required></label>`, async fd => {
    await api(`/api/finance/${encodeURIComponent(e.id)}`, { method: 'PATCH', body: JSON.stringify({ status: income ? 'Recebido' : 'Pago', settledAt: fd.get('settledAt') }) });
    toast('Baixa registrada.'); await refreshView();
  }, 'Confirmar');
}
function openFinanceForm(e = null, preset = {}) {
  const keyOf = onceKeys(), now = e || preset, kinds = { Receita: ['Previsto', 'Faturado', 'Recebido', 'Cancelado'], Despesa: ['Previsto', 'A pagar', 'Pago', 'Cancelado'] };
  openModal(e ? 'Editar lançamento' : 'Novo lançamento', `<div class="form-grid"><label>Cliente<select name="clientId" id="finClient" required>${state.clients.map(c => `<option value="${esc(c.id)}" ${c.id === now.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label><label>Processo<select name="processId" id="finProcess"></select></label>
    <label>Tipo<select name="direction" id="finDirection"><option value="Receita">Dinheiro que entra</option><option value="Despesa" ${now.direction === 'Despesa' ? 'selected' : ''}>Dinheiro que sai</option></select></label><label>Categoria<select name="category">${optionList(['Honorários fixos', 'Honorários de êxito', 'Custas', 'Perito', 'Correspondente', 'Reembolso', 'Outros'], now.category)}</select></label>
    <label>Valor<input name="amount" type="number" min="0.01" step="0.01" value="${now.amount ?? ''}" required></label><label>Vencimento<input name="dueDate" type="date" value="${esc(now.dueDate || '')}"></label><label>Situação<select name="status" id="finStatus"></select></label><label id="finSettled"><span></span><input name="settledAt" type="date" value="${esc(now.settledAt || '')}"></label>
    <label class="wide">Descrição<input name="description" maxlength="500" value="${esc(now.description || '')}"></label><label class="wide">Observações<textarea name="notes">${esc(now.notes || '')}</textarea></label></div>`, async fd => {
    const row = Object.fromEntries(fd), done = settled(row);
    if (!done) row.settledAt = '';
    if (!done && row.status !== 'Cancelado' && !row.dueDate) throw new Error('Informe o vencimento. Sem ele, o valor não aparece como vencido nem na cobrança.');
    if (e) await api(`/api/finance/${encodeURIComponent(e.id)}`, { method: 'PATCH', body: JSON.stringify(row) }); else await postOnce('/api/finance', row, keyOf);
    toast(e ? 'Lançamento atualizado.' : 'Lançamento registrado.'); await refreshView();
  }, e ? 'Salvar' : 'Registrar');
  const client = $('#finClient'), process = $('#finProcess'), kind = $('#finDirection'), status = $('#finStatus');
  // Sem cliente escolhido, aparecem todos os processos; escolher um já traz o cliente dele.
  const processes = keep => { const list = state.processes.filter(p => !client.value || p.clientId === client.value); process.innerHTML = `<option value="">Sem vínculo</option>${processOptions(keep, list)}`; };
  const statuses = keep => { status.innerHTML = optionList(kinds[kind.value], keep); dates(); };
  const dates = () => { const done = settled({ status: status.value }); $('#finSettled').hidden = !done; $('#finSettled span').textContent = status.value === 'Pago' ? 'Pago em' : 'Recebido em'; const input = $('#finSettled input'); input.required = done; if (done && !input.value) input.value = todayIso(); };
  client.onchange = () => processes(process.value); process.onchange = () => { const p = state.processes.find(x => x.id === process.value); if (p && client.value !== p.clientId) { client.value = p.clientId; processes(p.id); } };
  kind.onchange = () => statuses(); status.onchange = dates; processes(now.processId); statuses(now.status);
}

// ---------- Documentos ----------
async function renderDocuments() {
  const [, { documents }] = await Promise.all([refreshCore(), api('/api/documents')]); state.documents = documents;
  const titles = Object.fromEntries(state.processes.map(p => [p.id, p.title])), all = documents.filter(d => d.name !== CASE_LIST_NAME).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  content.innerHTML = `<div class="toolbar"><div class="toolbar-actions grow"><input id="docSearch" class="search" type="search" aria-label="Buscar documento" placeholder="Nome do arquivo ou processo"><select id="docFilter" class="filter" aria-label="Tipo"><option value="file">Arquivos</option><option value="text">Anotações, avisos e fichas</option><option value="">Todos</option></select></div>${canWrite() ? '<button id="newDocument" class="primary">Enviar documentos</button>' : ''}</div><div class="panel" id="docPanel"></div>`;
  const draw = () => {
    const q = plain($('#docSearch').value), f = $('#docFilter').value, rows = all.filter(d => (!f || (DOC_KIND(d.name) === 'file') === (f === 'file')) && plain(`${d.name} ${titles[d.processId] || ''}`).includes(q));
    $('#docPanel').innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Documento</th><th>Processo</th><th>Guardado em</th><th>Tamanho</th><th></th></tr></thead><tbody>${rows.slice(0, 200).map(d => `<tr><td><strong>${esc(d.name.replace(/^\[([^\]]+)\] /, '$1: '))}</strong></td><td>${d.processId ? caseLink(d.processId, titles[d.processId]) : 'Sem processo'}</td><td>${d.createdAt ? date(dayInBrazil(d.createdAt)) : '—'}</td><td>${formatBytes(d.size)}</td><td>${docLinks(d)}</td></tr>`).join('')}</tbody></table></div>${rows.length > 200 ? `<p class="muted">Mostrando os 200 mais novos de ${rows.length}. Use a busca para achar os outros.</p>` : ''}` : '<div class="empty">Nenhum documento nesta lista.</div>';
    bindProcessLinks();
  };
  $('#docSearch').oninput = draw; $('#docFilter').onchange = draw; draw();
  if ($('#newDocument')) $('#newDocument').onclick = openDocumentForm;
}

// ---------- Relatórios ----------
async function renderReports() {
  await refreshCore();
  content.innerHTML = `<div class="panel no-print"><div class="form-grid"><label>Por cliente<select id="reportClient"><option value="">Escolha</option>${state.clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label><label>Por processo<select id="reportProcess"><option value="">Escolha</option>${processOptions()}</select></label></div></div><div id="reportOut"></div>`;
  const out = $('#reportOut'), show = html => { out.innerHTML = html; if ($('#reportPrint')) $('#reportPrint').onclick = () => print(); bindProcessLinks(); };
  const facts = rows => `<dl class="facts">${rows.filter(x => x[1] !== null && x[1] !== undefined && x[1] !== '').map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  const head = (title, more = '') => `<img class="logo print-only" src="/logo.svg" width="787" height="249" alt=""><div class="toolbar"><h3>${esc(title)}</h3><div class="toolbar-actions">${more}<button class="secondary" id="reportPrint">Imprimir ou salvar em PDF</button></div></div><p class="muted">Relatório de ${todayText()}</p>`;
  const load = (other, fn) => async event => { const id = event.target.value; $(other).value = ''; if (!id) return show(''); show('<p class="muted">Montando o relatório…</p>'); try { show(`<div class="panel">${await fn(id)}</div>`); } catch (error) { if (!error.handled) show(`<p class="danger-text">${esc(error.message)}</p>`); } };
  $('#reportClient').onchange = load('#reportProcess', async id => {
    const { report: x } = await api(`/api/reports/client/${encodeURIComponent(id)}`);
    return `${head(state.clients.find(c => c.id === id)?.name || 'Cliente', `<a class="secondary" href="/api/reports/client/${encodeURIComponent(id)}/export?format=csv">Baixar planilha</a>`)}${facts([['Processos', x.summary.processes], ['Risco alto', x.summary.highRisk], ['Tarefas abertas', x.summary.pendingTasks], ['Valor pedido', x.summary.requestedValueKnownCount ? `${money(x.summary.requestedValueKnownTotal)}, em ${qty(x.summary.requestedValueKnownCount, 'processo')} com valor` : ''], ['Honorários a receber', x.finance ? money(x.finance.revenuePending) : ''], ['Já recebido', x.finance ? money(x.finance.revenueReceived) : '']])}<h4>Processos</h4>${processTable(state.processes.filter(p => p.clientId === id))}`;
  });
  $('#reportProcess').onchange = load('#reportClient', async id => {
    const { report: x } = await api(`/api/reports/process/${encodeURIComponent(id)}`), p = state.processes.find(q => q.id === id) || x.process;
    return `${head(p.title)}${facts([['Cliente', p.clientName], ['Número', p.number], ['Área', p.area], ['Fase', p.stage], ['Responsável', p.owner], ['Risco', p.risk], ['Próximo prazo', p.nextDeadline ? date(p.nextDeadline) : ''], ['Próxima providência', p.nextAction], ['Tarefas abertas', x.tasks.pending], ['Documentos guardados', x.documents.total], ['Medidas de execução', x.executions.total], ['Honorários a receber', x.finance ? money(x.finance.revenuePending) : ''], ['Já recebido', x.finance ? money(x.finance.revenueReceived) : '']])}${[['Fatos', p.facts], ['Nossa tese', p.ourThesis], ['Provas', p.evidence], ['Estratégia', p.strategy]].filter(m => m[1]).map(([k, v]) => `<h4>${k}</h4><div class="memory">${esc(v)}</div>`).join('')}<p class="toolbar-actions">${caseLink(id, 'Abrir processo')}</p>`;
  });
}

// ---------- Integrações ----------
async function renderIntegrations() {
  const quiet = path => api(path).catch(error => { if (error.handled) throw error; return null; });
  const [status, djen, leads] = await Promise.all([api('/api/integrations/status'), quiet('/api/djen'), quiet('/api/leads'), refreshCore()]);
  const last = (leads?.leads || []).filter(l => !isTestLead(l)).map(l => l.createdAt).sort().at(-1), info = djen ? djenInfo(djen, state.djenError) : { ok: false, text: 'Não consegui ler a situação da consulta.' };
  const on = ['Funcionando', 'low'], file = ['Por arquivo', 'mid'], off = ['Desligado', ''], tools = djenCan('admin', 'lawyer') && (status.google.configured || status.openai.configured);
  const rows = [
    ['bell', 'Intimações dos tribunais (DJEN)', info.ok ? on : ['Pendente', 'high'], `${info.text} A consulta sai deste navegador e só funciona no Brasil.`, 'djen', 'Abrir Intimações'],
    ['shield', 'Empresas vigiadas', state.clients.some(c => c.watch) ? on : ['Nenhuma marcada', 'mid'], 'Marque "Vigiar esta empresa" no cadastro do cliente. A Central procura o nome no DJEN e lembra da certidão trabalhista semanal.', 'clients', 'Abrir Clientes'],
    ['phone', 'Aplicativo no celular', ['Disponível', 'low'], 'A Central instala na tela inicial do Android e do iPhone, sem loja.', 'app', 'Como instalar'],
    ['refresh', 'Andamentos do CNJ (DataJud)', ['Sob demanda', 'low'], 'Na página do processo, "Ver andamentos no CNJ". Só o número do processo sai daqui. A base pode atrasar e não serve para contar prazo.', 'processes', 'Abrir Processos'],
    ['upload', 'Planilha do escritório', file, 'Leva clientes, processos, audiências e pendências para a Central. Repetir não duplica.', 'import', 'Importar planilha'],
    ['calendar', 'Agenda do celular ou do Google', file, 'No Calendário, "Levar para a agenda" baixa os prazos futuros. Quando os prazos mudarem, baixe de novo.', 'calendar', 'Abrir Calendário'],
    ['inbox', 'Formulário do site', last ? on : ['Sem contato ainda', 'mid'], last ? `Último contato recebido em ${date(dayInBrazil(last))}.` : 'Nenhum contato real chegou. Envie um teste pelo site para conferir a ligação.', 'leads', 'Abrir Contatos'],
    ['scale', 'Índices do Banco Central', ['Sob demanda', 'low'], 'IPCA e taxa legal, usados para atualizar débito.', 'atendimento', 'Abrir Atendimento'],
    ['link', 'eproc, PJe, Projudi e Domicílio Judicial', ['Sem ligação', ''], 'Esses sistemas exigem certificado ou senha da advogada. A conferência continua sendo feita neles.', '', ''],
    ['link', 'Gmail, Agenda e Drive do Google', status.google.configured ? on : off, status.google.configured ? 'Leitura de assunto, remetente e data. O conteúdo não é guardado.' : 'Exige criar um acesso na conta Google do escritório e publicar de novo. Nada depende disso para usar a Central.', '', ''],
    ['note', 'Rascunhos por inteligência artificial', status.openai.configured ? on : off, status.openai.configured ? 'Todo rascunho precisa de revisão da advogada e não é salvo sozinho.' : 'Tem custo por uso e envia dados do caso para fora do escritório. Fica desligado até alguém decidir o contrário.', '', '']
  ];
  content.innerHTML = `<div class="panel"><div class="list">${rows.map(([i, name, [label, tone], text, view, action]) => `<div class="list-item link-row">${icon(i === 'link' ? 'plug' : i)}<div><strong>${name}</strong> <span class="badge ${tone}">${label}</span><p class="muted">${esc(text)}</p></div>${view && (view !== 'import' || canWrite()) ? `<button class="action-link" ${view === 'app' ? 'id="linkApp"' : view === 'import' ? 'id="linkImport"' : `data-go="${view}"`}>${action}</button>` : ''}</div>`).join('')}</div>${tools ? '<p><button class="secondary" id="linkTools">Abrir ferramentas do Google e de IA</button></p>' : ''}</div>`;
  $('#linkApp').onclick = openInstall;
  if ($('#linkImport')) $('#linkImport').onclick = act(async () => { await refreshCore(); openImport(); });
  if (tools) $('#linkTools').onclick = act(integrationTools);
}

// ---------- Histórico ----------
const AUDIT_ENTITIES = { client: 'cliente', process: 'processo', task: 'tarefa', document: 'documento', agreement: 'acordo', execution: 'medida de execução', 'financial-entry': 'lançamento financeiro', lead: 'contato do site', user: 'usuário', 'preventive-assessment': 'auditoria preventiva', 'preventive-item': 'item da auditoria preventiva' };
const AUDIT_ACTIONS = { LOGIN: 'Entrou na Central', LOGOUT: 'Saiu da Central', PASSWORD_CHANGED: 'Trocou a própria senha', PASSWORD_RESET_BY_ADMIN: 'Trocou a senha de outro usuário', SESSIONS_REVOKED_BY_ADMIN: 'Desconectou outro usuário', BOOTSTRAP_ADMIN: 'Criou o primeiro usuário', MFA_SETUP_STARTED: 'Começou a ativar a verificação em duas etapas', MFA_ENABLED: 'Ativou a verificação em duas etapas', MFA_DISABLED: 'Desativou a verificação em duas etapas', MFA_RECOVERY_CODE_USED: 'Entrou com código de recuperação', MFA_RECOVERY_CODES_REGENERATED: 'Gerou novos códigos de recuperação', EVIDENCE_METADATA_INGESTED: 'Registrou uma evidência', EVIDENCE_LINKED: 'Vinculou intimação ao processo', EVIDENCE_DISMISSED: 'Arquivou intimação sem vínculo', DJEN_OABS_UPDATED: 'Mudou as OABs consultadas', AUDIT_LOCAL: 'Conferiu o cadastro do processo', AI_DRAFT_GENERATED: 'Gerou rascunho por IA', GOOGLE_READ_SNAPSHOT: 'Leu dados do Google', DAILY_BRIEF_GOOGLE_READ: 'Montou o resumo com o Google', QA_SYNTHETIC_USER_CREATED: 'Criou o usuário de teste', QA_SYNTHETIC_CREDENTIAL_SYNCED: 'Atualizou o usuário de teste', QA_SYNTHETIC_USER_DISABLED: 'Desativou o usuário de teste' };
function auditText(x, names = {}) {
  const d = x.detail || {}, what = AUDIT_ENTITIES[x.entity] || x.entity, name = names[x.entityId] || d.title || d.name || '';
  if (x.action === 'DJEN_PERIOD_IMPORTED') return `Consultou o DJEN ${d.name ? `pelo nome ${d.name}` : `pela OAB ${x.entityId}`}, de ${date(d.from)} a ${date(d.to)}: ${qty(d.received, 'publicação', 'publicações')}, ${qty(d.created, 'nova')}`;
  const verb = AUDIT_ACTIONS[x.action] || ({ CREATE: 'Cadastrou', UPDATE: 'Alterou', UPLOAD: 'Guardou', CONVERT: 'Transformou em cliente o' }[x.action] || 'Registrou em');
  return `${verb}${AUDIT_ACTIONS[x.action] ? '' : ` ${what}`}${name ? `: ${name}` : ''}`;
}
async function renderAudit() {
  const [, { auditLog }, users] = await Promise.all([refreshCore(), api('/api/audit-log'), canSee('users') ? api('/api/users').then(r => r.users) : []]);
  const names = Object.fromEntries([...state.clients.map(c => [c.id, c.name]), ...[...state.processes, ...state.tasks].map(x => [x.id, x.title]), ...users.map(u => [u.id, u.name])]), who = a => a?.id === state.session?.id ? state.session.name : names[a?.id] || ROLE_NAMES[a?.role] || 'Sistema';
  const rows = auditLog.map(x => ({ at: new Date(x.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }), who: who(x.actor), text: auditText(x, names), access: /^(LOGIN|LOGOUT|MFA|PASSWORD|SESSIONS)/.test(x.action) }));
  content.innerHTML = `<div class="toolbar"><div class="toolbar-actions grow"><input id="auditSearch" class="search" type="search" aria-label="Buscar no histórico" placeholder="Pessoa, processo ou ação"><select id="auditFilter" class="filter" aria-label="Tipo"><option value="work">Mudanças no trabalho</option><option value="access">Entradas e senhas</option><option value="">Tudo</option></select></div></div><div class="panel" id="auditPanel"></div><p class="muted">Últimos ${rows.length} registros. Cada mudança fica gravada com data e autor e não pode ser apagada.</p>`;
  const draw = () => { const q = plain($('#auditSearch').value), f = $('#auditFilter').value, list = rows.filter(r => (!f || r.access === (f === 'access')) && plain(`${r.who} ${r.text}`).includes(q)); $('#auditPanel').innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th>Quando</th><th>Quem</th><th>O que fez</th></tr></thead><tbody>${list.map(r => `<tr><td>${r.at}</td><td>${esc(r.who)}</td><td>${esc(r.text)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nada nesta lista.</div>'; };
  $('#auditSearch').oninput = draw; $('#auditFilter').onchange = draw; draw();
}
function auditHtml(p, a) {
  return `${a.findings.map(f => `<div class="finding"><span class="badge ${['Crítico', 'Alto'].includes(f.severity) ? 'high' : f.severity === 'Médio' ? 'mid' : 'low'}">${esc(f.severity)}</span> ${esc(f.message)}</div>`).join('')}${a.nextActions.length ? `<h4>O que fazer</h4><ul>${a.nextActions.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<p class="muted">Confere só o que está cadastrado. Não substitui a análise da advogada.</p>`;
}
function openUserForm() {
  openModal('Novo usuário', `<div class="form-grid"><label>Nome<input name="name" maxlength="160" required></label><label>Usuário para entrar<input name="username" minlength="3" maxlength="64" pattern="[a-zA-Z0-9._\\-]+" title="Letras sem acento, números, ponto, hífen ou sublinhado" autocapitalize="none" autocomplete="off" required></label><label>Perfil<select name="role"><option value="lawyer">Advogado(a): tudo, menos usuários</option><option value="assistant">Assistente: sem financeiro nem histórico</option><option value="auditor">Auditor(a): só leitura</option><option value="admin">Administrador(a): tudo</option></select></label><label>Senha temporária<input name="password" type="password" minlength="14" autocomplete="new-password" required></label><p class="muted wide">Pelo menos 14 caracteres. A pessoa troca a senha depois de entrar.</p></div>`, async fd => {
    await api('/api/users', { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(Object.fromEntries(fd)) }); toast('Usuário criado.'); await refreshView();
  }, 'Criar usuário');
}

// ---------- Atendimento ----------
async function renderAtendimento(selected = state.caseProcess) {
  await refreshCore();
  const process = state.processes.find(p => p.id === selected) || null;
  state.caseProcess = process?.id;
  content.innerHTML = `<div class="panel"><div class="toolbar end"><label class="grow">Processo ou caso<select id="caseProcess"><option value="">${state.processes.length ? 'Escolha' : 'Nenhum cadastrado'}</option>${processOptions(process?.id)}</select></label>${process ? caseLink(process.id, 'Abrir processo') : ''}</div>
    <div class="quick"><button class="secondary" id="caseInterview" ${process ? '' : 'disabled'}>${icon('note')}Ata da primeira consulta</button><button class="secondary" id="caseContract" ${process ? '' : 'disabled'}>${icon('file')}Contrato e procuração</button><button class="secondary" id="caseLimit">${icon('clock')}Calcular prescrição</button><button class="secondary" id="caseDebt">${icon('chart')}Atualizar débito</button></div></div>
    <div class="panel" id="casePanel">${process ? '<p class="muted">Carregando a pasta…</p>' : `<div class="empty">${state.processes.length ? 'Escolha o processo para ver a pasta do cliente e gerar documentos.' : 'Cadastre um processo para montar a pasta do cliente.'} Prescrição e débito já podem ser calculados.</div>`}</div>`;
  $('#caseProcess').onchange = e => renderAtendimento(e.target.value);
  $('#caseDebt').onclick = () => openDebt(process); $('#caseLimit').onclick = () => openPrescricao(process); bindProcessLinks();
  if (!process) return;
  const client = state.clients.find(c => c.id === process.clientId) || { name: process.clientName || '' };
  $('#caseInterview').onclick = () => openInterview(process, client); $('#caseContract').onclick = () => openContract(process, client);
  await renderCaseFile(process, client);
}

// ---------- Prescrição ----------
function openPrescricao(process = null) {
  const keyOf = onceKeys(), today = todayIso(), rules = [...PRESCRICOES].sort((a, b) => (b.area === process?.area) - (a.area === process?.area)), save = Boolean(process) && canWrite(); let found = null;
  openModal('Calcular prescrição ou decadência', `<div class="form-grid"><label class="wide">Situação<select id="ruleName">${rules.map(r => `<option>${esc(r.name)}</option>`).join('')}</select></label><label><span id="ruleFrom"></span><input type="date" id="ruleStart" max="${today}"></label></div><div id="ruleOut" aria-live="polite"></div>${save ? '<label class="check-line"><input type="checkbox" name="checked" required> Conferi a regra, a data e o que suspende ou interrompe</label>' : '<p class="muted">Escolha um processo antes, em Atendimento, para criar alertas a partir deste cálculo.</p>'}`, save ? async () => {
    if (!found) throw new Error('Informe a data.');
    const { rule, start, limit, safe } = found;
    if (safe < today) throw new Error('Este prazo já passou. Confira o que suspende ou interrompe antes de seguir.');
    const jobs = [{ dueDate: safe, priority: 'Crítica', text: 'último dia para ajuizar' }, ...prescricaoAlerts(safe, today)];
    for (const j of jobs) await postOnce('/api/tasks', { title: `Prescrição, ${j.text}: ${rule.name}`.slice(0, 220), priority: j.priority, dueDate: j.dueDate, processId: process.id, owner: process.owner || '' }, keyOf);
    await saveCaseText(process.id, noteName(), noteText(`Prescrição conferida: ${rule.name}.\n${rule.from}: ${date(start)}. Limite: ${date(limit)}.\nBase: ${rule.base}.${rule.note ? ` ${rule.note}` : ''}`));
    toast(`${qty(jobs.length, 'alerta criado', 'alertas criados')}.`); await refreshView();
  } : null, 'Criar alertas');
  const draw = () => {
    const rule = rules[$('#ruleName').selectedIndex], start = $('#ruleStart').value, out = $('#ruleOut'); found = null; $('#ruleFrom').textContent = rule.from;
    const base = `<p><strong>${esc(rule.base)}.</strong> ${esc(rule.note)}</p>`;
    if (!start) { out.innerHTML = base; return; }
    const limit = prescricaoLimit(rule, start), left = daysBetween(today, limit); let safe = limit; while (!openDay(safe)) safe = isoShift(safe, -1);
    found = { rule, start, limit, safe };
    out.innerHTML = `<p class="${left < 60 ? 'danger-text' : ''}"><strong>Limite: ${date(limit)}.</strong> ${left < 0 ? `Passou há ${days(-left)}.` : left === 0 ? 'É hoje.' : left === 1 ? 'Falta 1 dia.' : `Faltam ${left} dias.`}${safe !== limit ? ` Não é dia útil: conte com ${date(safe)}.` : ''}</p>${rule.reach ? `<p>Ajuizando hoje, alcança verbas desde ${date(prescricaoLimit({ years: -rule.reach }, today))}.</p>` : ''}${base}`;
  };
  $('#ruleName').onchange = draw; $('#ruleStart').onchange = draw; draw();
}
