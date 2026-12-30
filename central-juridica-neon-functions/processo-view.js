// Página do processo: linha do tempo, tarefas, dados e memória do caso. Anexado ao app.js por build.mjs.
// Sem tabela nova: anotação é documento do processo, com a cifra e a auditoria que já existem.
const TIMELINE_GROUPS = ['Tudo', 'Intimações', 'Andamentos', 'Anotações', 'Documentos', 'Tarefas', 'Dinheiro'];
const processEnded = p => p.status === 'Encerrado';

async function renderProcess(id) {
  const role = state.session?.role, optional = (path, key) => api(path).then(r => r[key]).catch(error => { if (error.handled) throw error; return null; });
  const [, { process: p, client }, documents, djen, agreements, executions, finance] = await Promise.all([
    refreshCore(), api(`/api/processes/${encodeURIComponent(id)}`), optional(`/api/documents?processId=${encodeURIComponent(id)}`, 'documents'), optional('/api/djen', 'items'), optional('/api/agreements', 'agreements'), optional('/api/executions', 'executions'), role === 'assistant' ? null : optional('/api/finance', 'entries')
  ]);
  if (state.view !== 'process' || state.viewId !== id) return;
  const mine = list => (list || []).filter(x => x.processId === id), today = todayIso(), write = canWrite(), tasks = state.tasks.filter(t => t.processId === id);
  const open = [...tasks.filter(t => t.status !== 'Concluída').map(t => ({ kind: 'task', id: t.id, date: t.dueDate || '', title: t.title, note: t.owner || '', priority: t.priority })), ...(p.nextDeadline && !processEnded(p) ? [{ kind: 'process', id, date: p.nextDeadline, title: p.nextAction || 'Prazo do processo', note: 'Registrado nos dados do processo' }] : [])].sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const waiting = (djen || []).filter(x => x.status === 'Pendente' && sameNumber(x.number, p.number)).length, whats = whatsappLink(client?.phone, `Olá, ${client?.name || ''}.`);
  const facts = [['Cliente', esc(client?.name || '—')], ['Número', p.number ? `${esc(p.number)} <button type="button" class="action-link" id="copyNumber">Copiar</button>` : 'Sem número'], ['Área', esc(p.area)], ['Fase', esc(p.stage || '—')], ['Responsável', esc(p.owner || '—')], ['Risco', esc(p.risk)], ...[['Valor pedido', p.requestedValue], ['Proposta inicial', p.agreementInitial], ['Teto de acordo', p.agreementCeiling]].filter(x => x[1] !== null && x[1] !== undefined).map(([k, v]) => [k, money(v)])];
  const memory = [['Fatos', p.facts], ['Nossa tese', p.ourThesis], ['Tese da outra parte', p.opposingThesis], ['Provas', p.evidence], ['Estratégia', p.strategy]].filter(x => x[1]);
  $('#pageTitle').textContent = 'Processo';
  content.innerHTML = `<div class="ficha-head"><button class="back" data-go="processes">${icon('left')}Processos</button><h2>${esc(p.title)}</h2>
      <div class="flags">${['Ativo', 'Em andamento'].includes(p.status) ? '' : `<span class="badge">${esc(p.status)}</span>`}${['Alto', 'Médio-alto'].includes(p.risk) ? `<span class="badge high">Risco ${esc(p.risk.toLowerCase())}</span>` : ''}${!processEnded(p) && !open.length ? '<span class="badge mid">Sem próximo passo</span>' : ''}</div>
      <div class="toolbar toolbar-actions">${write ? '<button class="primary" id="processTask">Nova tarefa</button><button class="secondary" id="processNote">Anotar</button><button class="secondary" id="processSteps">Aplicar roteiro</button>' : ''}<button class="secondary" id="processCase">Pasta e documentos</button>${client && write ? '<button class="secondary" id="processNotice">Avisar cliente</button>' : ''}${write ? '<button class="secondary" id="editProcess">Editar</button>' : ''}</div></div>
    ${waiting ? `<div class="panel toolbar"><span class="danger-text"><strong>${qty(waiting, 'intimação deste processo espera', 'intimações deste processo esperam')} revisão.</strong></span><button class="primary" id="processDjen">Revisar</button></div>` : ''}
    <div class="ficha"><div class="stack"><div class="panel"><h3>A fazer</h3><div class="list" id="processTodo">${open.map(x => dueCard(x, today)).join('') || '<div class="empty">Nada marcado. Crie uma tarefa ou aplique um roteiro.</div>'}</div></div>
      <div class="panel"><div class="toolbar"><h3>Linha do tempo</h3>${cnjCheck(p.number) ? '<button class="secondary" id="processMoves">Ver andamentos no CNJ</button>' : ''}</div><div id="movesOut"></div><div class="chips" id="timelineChips"></div><ol class="timeline" id="timeline"></ol></div></div>
      <div class="stack"><div class="panel"><h3>Dados</h3><dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${whats ? `<p><a class="action-link" href="${esc(whats)}" target="_blank" rel="noopener noreferrer">Abrir conversa no WhatsApp</a></p>` : ''}</div>
      <div class="panel"><h3>Memória do caso</h3>${memory.map(([k, v]) => `<h4>${k}</h4><div class="memory">${esc(v)}</div>`).join('') || `<p class="muted">Nada registrado. Use Editar para anotar fatos, tese e estratégia.</p>`}</div>
      ${role === 'assistant' ? '' : '<div class="panel"><h3>Conferência automática</h3><p class="muted">Aponta prazo, dados que faltam e margem de acordo incoerente.</p><button class="secondary" id="auditProcess">Conferir cadastro</button><div id="processAudit"></div></div>'}</div></div>`;
  $$('.process-open', $('#processTodo')).forEach(b => b.remove());
  bindTaskState();
  const source = { process: p, djen: mine(djen), tasks, documents: documents || [], finance: mine(finance), agreements: mine(agreements), executions: mine(executions) };
  drawTimeline(id, source);
  if (write) {
    $('#processTask').onclick = () => openTaskForm(null, id);
    $('#processNote').onclick = () => openNote(id);
    $('#processSteps').onclick = () => openRoteiro(p);
    $('#editProcess').onclick = () => openModal('Editar processo', processStatus(p) + processFields(p), async fd => { if (fd.get('number') !== (p.number || '')) checkNumber(fd); await api(`/api/processes/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(Object.fromEntries(fd)) }); toast('Processo atualizado.'); await refreshView(); }, 'Salvar alterações');
  }
  if ($('#processNotice')) $('#processNotice').onclick = () => openNotice('andamento', client, [p], () => noticeTexts.update({ name: client.name, title: p.title, stage: p.stage }));
  if ($('#processDjen')) $('#processDjen').onclick = async () => { await navigate('djen'); openDjenReview(onlyDigits(p.number)); };
  $('#processCase').onclick = () => { state.caseProcess = id; navigate('atendimento'); };
  if ($('#copyNumber')) $('#copyNumber').onclick = act(async b => { await navigator.clipboard.writeText(p.number); b.textContent = 'Copiado'; });
  if ($('#auditProcess')) $('#auditProcess').onclick = act(async () => { const r = await api(`/api/processes/${encodeURIComponent(id)}/audit`, { method: 'POST' }); $('#processAudit').innerHTML = auditHtml(p, r.audit); });
  if ($('#processMoves')) $('#processMoves').onclick = act(async () => {
    const out = $('#movesOut'); out.innerHTML = '<p class="muted">Consultando o CNJ…</p>';
    try {
      const r = await api(`/api/processes/${encodeURIComponent(id)}/andamentos`), moves = r.records.flatMap(x => x.movements.map(m => ({ ...m, detail: [m.detail, x.organ].filter(Boolean).join('. ') })));
      (state.moves ||= {})[id] = moves;
      out.innerHTML = `<p class="muted">${moves.length ? `${qty(moves.length, 'andamento')} da base ${esc(r.court)} do CNJ, atualizada em ${r.records.map(x => x.updatedAt ? date(dayInBrazil(x.updatedAt)) : 'data não informada').join(' e ')}. A base pode atrasar e não serve para contar prazo.` : 'O CNJ não tem este processo na base pública. Pode ser sigiloso, novo ou ainda não enviado pelo tribunal.'}</p>`;
      drawTimeline(id, source);
    } catch (error) { out.innerHTML = `<p class="danger-text">${esc(error.message)}</p>`; }
  });
}

function drawTimeline(id, source, group = 'Tudo', all = false) {
  const items = caseTimeline({ ...source, moves: state.moves?.[id] || [] }, { dayOf: v => v ? dayInBrazil(v) : '', brl: money });
  const groups = TIMELINE_GROUPS.filter(g => g === 'Tudo' || items.some(x => x.group === g)), rows = items.filter(x => group === 'Tudo' || x.group === group), shown = all ? rows : rows.slice(0, 25);
  $('#timelineChips').innerHTML = groups.length > 2 ? groups.map(g => `<button aria-pressed="${g === group}" data-group="${g}">${g}</button>`).join('') : '';
  $('#timeline').innerHTML = shown.map(x => `<li class="${x.hot ? 'hot' : ''}"><span class="dot">${icon(x.icon)}</span><div><strong>${esc(x.title)}</strong> ${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(x.linkText)}</a>` : ''}<br><small>${date(x.day)}${x.detail ? `. ${esc(x.detail)}` : ''}</small>${x.textFrom ? `<div class="memory" data-text="${esc(x.textFrom)}"></div>` : ''}</div></li>`).join('');
  const more = $('#timelineMore'); if (more) more.remove();
  if (rows.length > shown.length) { $('#timeline').insertAdjacentHTML('afterend', `<button class="secondary" id="timelineMore">Mostrar os ${rows.length - shown.length} mais antigos</button>`); $('#timelineMore').onclick = () => drawTimeline(id, source, group, true); }
  $$('#timelineChips button').forEach(b => { b.onclick = () => drawTimeline(id, source, b.dataset.group); });
  // O texto da anotação está cifrado no servidor: vem um a um, só do que está na tela.
  $$('#timeline [data-text]').forEach(async box => { try { const r = await fetch(box.dataset.text, { credentials: 'same-origin' }); box.textContent = r.ok ? (await r.text()).split('\n\n').slice(1).join('\n\n') : 'Não consegui abrir esta anotação.'; } catch { box.textContent = 'Não consegui abrir esta anotação.'; } });
}

const noteName = () => `${NOTE_PREFIX}${todayIso()} ${new Date().toISOString().slice(11, 23).replace(/\D/g, '')}.txt`;
const noteText = text => `Anotado em ${new Date().toISOString()} por ${state.session?.name || state.session?.username || ''}\n\n${text}`;
function openNote(processId) {
  openModal('Anotar no processo', '<label>Anotação<textarea name="text" rows="7" maxlength="8000" required></textarea></label><p class="muted">Fica na linha do tempo, com data e autor. Depois de salva, não muda: para corrigir, escreva outra.</p>', async fd => {
    const text = String(fd.get('text')).trim();
    if (!text) throw new Error('Escreva a anotação.');
    await saveCaseText(processId, noteName(), noteText(text));
    toast('Anotação salva.'); await refreshView();
  });
}

function openRoteiro(process) {
  const keyOf = onceKeys(), order = [...ROTEIROS].sort((a, b) => (b.area === process.area) - (a.area === process.area));
  openModal('Aplicar roteiro', `<p>Cria de uma vez as tarefas usuais deste tipo de trabalho. Desmarque o que não serve e ajuste as datas.</p><div class="form-grid"><label>Roteiro<select id="roteiro">${order.map(r => `<option>${esc(r.name)}</option>`).join('')}</select></label><label><span id="roteiroBase">Começar em</span><input type="date" id="roteiroStart" value="${todayIso()}"></label></div><div id="roteiroSteps"></div><p class="muted">As datas são de organização interna. Prazo processual é o que está nos autos.</p>`, async () => {
    const rows = $$('#roteiroSteps .doc-row').map(r => ({ on: $('[type=checkbox]', r).checked, title: $('[type=checkbox]', r).value, priority: r.dataset.priority, dueDate: $('[type=date]', r).value })).filter(r => r.on);
    if (!rows.length) throw new Error('Marque ao menos um passo.');
    if (rows.some(r => !r.dueDate)) throw new Error('Preencha a data dos passos marcados.');
    for (const { title, priority, dueDate } of rows) await postOnce('/api/tasks', { title, priority, dueDate, processId: process.id, owner: process.owner || '' }, keyOf);
    toast(`${qty(rows.length, 'tarefa criada', 'tarefas criadas')}.`); await refreshView();
  }, 'Criar tarefas');
  const draw = () => {
    const r = order[$('#roteiro').selectedIndex]; $('#roteiroBase').textContent = r.before ? 'Data da audiência' : 'Começar em';
    let steps; try { steps = roteiroSteps(r, $('#roteiroStart').value); } catch (error) { $('#roteiroSteps').innerHTML = `<p class="danger-text">${esc(error.message)}</p>`; return; }
    const today = todayIso();
    $('#roteiroSteps').innerHTML = steps.map(s => `<div class="doc-row" data-priority="${s.priority}"><input type="checkbox" value="${esc(s.title)}" aria-label="${esc(s.title)}" ${s.dueDate < today ? '' : 'checked'}><span>${esc(s.title)}</span><input type="date" class="filter" aria-label="Data" value="${s.dueDate}"></div>`).join('');
  };
  $('#roteiro').onchange = draw; $('#roteiroStart').onchange = draw; draw();
}
