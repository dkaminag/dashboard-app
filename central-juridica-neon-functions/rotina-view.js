// Tela "Rotina": colar publicação, perícias, honorários vencidos e clientes sem notícia. Anexado ao app.js por build.mjs.
// Sem tabela nova: prazos viram tarefas, parcelas viram lançamentos, e publicações, fichas e avisos viram documentos do processo.
const SILENT_DAYS = 30;
const dayInBrazil = value => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(value));
const saveCaseText = (processId, name, text) => saveCaseDocument(processId, name, 'text/plain', new TextEncoder().encode(text));
const processOptions = (selected, list = state.processes) => list.map(p => `<option value="${esc(p.id)}" ${p.id === selected ? 'selected' : ''}>${esc(p.title)} · ${esc(p.clientName || '')}</option>`).join('');
// Mesma linha, mesma chave: tentar de novo depois de uma falha não duplica tarefa nem parcela.
function onceKeys() { const keys = new Map(); return row => { const id = JSON.stringify(row); if (!keys.has(id)) keys.set(id, crypto.randomUUID()); return keys.get(id); }; }
const postOnce = (path, row, keyOf) => api(path, { method: 'POST', headers: { 'Idempotency-Key': keyOf(row) }, body: JSON.stringify(row) });

async function renderRotina() {
  await refreshCore();
  const write = canSaveDocuments();
  const [{ documents }, finance] = await Promise.all([api('/api/documents'), state.session?.role === 'assistant' ? null : api('/api/finance')]);
  const exams = (await Promise.all(latestExams(documents).map(async d => {
    const response = await fetch(`/api/documents/${encodeURIComponent(d.id)}/content`, { credentials: 'same-origin' });
    if (!response.ok) throw new Error('Não consegui abrir uma ficha de perícia.');
    return { ...parseExam(await response.text()), name: d.name, processId: d.processId };
  }))).filter(x => !EXAM_CLOSED.includes(x.status)).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  if (state.view !== 'rotina') return;
  const today = todayIso(), silent = silentClients({ clients: state.clients, processes: state.processes, documents, today, dayOf: dayInBrazil });
  const overdue = finance ? overdueByClient(finance.entries, today) : [];
  const process = id => state.processes.find(p => p.id === id), client = id => state.clients.find(c => c.id === id);
  const due = (label, iso) => iso ? `${label}: ${date(iso)}${iso < today ? ' (passou)' : ''}` : '';
  const line = (text, buttons) => `<div class="list-item toolbar"><div>${text}</div>${write ? `<div class="toolbar-actions">${buttons}</div>` : ''}</div>`;
  const waiting = silent.filter(s => s.days >= SILENT_DAYS), recent = silent.filter(s => s.days < SILENT_DAYS);
  const silentLine = s => line(`<strong>${esc(s.client.name)}</strong><small>${s.last ? `Último aviso em ${date(s.last)}, há ${days(s.days)}` : `Nenhum aviso registrado, há ${days(s.days)}`}</small>`, `<button class="secondary silent-notice" data-index="${silent.indexOf(s)}">Preparar aviso</button>`);
  content.innerHTML = `${write ? `<div class="quick"><button class="primary" id="pubPaste">${icon('bell')}Colar publicação</button><button class="secondary" id="examNew" ${state.processes.length ? '' : 'disabled'}>${icon('evidence')}Nova perícia</button>${finance ? `<button class="secondary" id="feeSplit" ${state.clients.length ? '' : 'disabled'}>${icon('wallet')}Parcelar honorários</button>` : ''}</div>` : ''}
    <div class="panel" id="examPanel"><h3>Perícias em andamento</h3><div class="list">${exams.map((x, i) => line(`<strong>${esc(x.kind)}</strong> <span class="badge ${x.date && x.date < today && x.status === 'Agendada' ? 'high' : ''}">${esc(x.status)}</span><br>${caseLink(x.processId, process(x.processId)?.title)}<small>${esc([x.date ? `${date(x.date)}${x.time ? ` às ${x.time}` : ''}${x.date < today && x.status === 'Agendada' ? ', já passou: atualize a situação' : ''}` : 'Sem data', x.place, x.expert && `perito: ${x.expert}`, due('Quesitos', x.questionsDue), due('Laudo', x.reportDue)].filter(Boolean).join('. '))}</small>`, `<button class="secondary exam-edit" data-index="${i}">Atualizar</button><button class="secondary exam-notice" data-index="${i}">Avisar cliente</button>`)).join('') || '<div class="empty">Nenhuma perícia em andamento.</div>'}</div></div>
    ${finance ? `<div class="panel" id="feePanel"><h3>Honorários vencidos</h3><div class="list">${overdue.map((g, i) => line(`<strong>${esc(client(g.clientId)?.name || 'Cliente')}</strong><small>${money(g.total)} em ${g.entries.length} ${g.entries.length === 1 ? 'parcela' : 'parcelas'}, a mais antiga há ${days(g.days)}</small>`, `<button class="secondary fee-notice" data-index="${i}">Preparar cobrança</button>`)).join('') || '<div class="empty">Nenhum honorário vencido.</div>'}</div>${overdue.length ? '<p class="muted">Recebeu? Dê baixa em Financeiro, no botão "Recebi".</p>' : ''}</div>` : ''}
    <div class="panel" id="silentPanel"><h3>Clientes sem notícia há mais de ${SILENT_DAYS} dias</h3><div class="list">${waiting.map(silentLine).join('') || `<div class="empty">${silent.length ? 'Todos foram avisados ou são recentes.' : 'Nenhum cliente com processo ativo.'}</div>`}</div>${recent.length ? `<details><summary>Avisados há menos tempo (${recent.length})</summary><div class="list">${recent.map(silentLine).join('')}</div></details>` : ''}<p class="muted">Conta desde o último aviso registrado aqui. Sem nenhum registro, conta desde o cadastro do processo.</p></div>`;
  bindProcessLinks();
  if (!write) return;
  $('#pubPaste').onclick = openPublication;
  $('#examNew').onclick = () => openExam();
  if ($('#feeSplit')) $('#feeSplit').onclick = openFeeSplit;
  $$('.exam-edit').forEach(b => { b.onclick = () => openExam(exams[b.dataset.index]); });
  $$('.exam-notice').forEach(b => { b.onclick = () => { const x = exams[b.dataset.index], p = process(x.processId); openNotice('perícia', client(p?.clientId), [p], q => noticeTexts.exam({ name: client(q.clientId)?.name, title: q.title, exam: x })); }; });
  $$('.fee-notice').forEach(b => { b.onclick = () => { const g = overdue[b.dataset.index], c = client(g.clientId), linked = [...new Set(g.entries.map(e => e.processId).filter(Boolean))].map(process).filter(Boolean); openNotice('cobrança', c, linked.length ? linked : state.processes.filter(p => p.clientId === g.clientId), () => noticeTexts.fee({ name: c?.name, ...g, brl: money })); }; });
  $$('.silent-notice').forEach(b => { b.onclick = () => { const s = silent[b.dataset.index]; openNotice('andamento', s.client, s.processes, p => noticeTexts.update({ name: s.client.name, title: p.title, stage: p.stage })); }; });
}

function openNotice(kind, client, processes, textFor) {
  const link = whatsappLink(client?.phone, 'x');
  openModal(`Aviso de ${kind}`, `<div class="form-grid">${processes.length > 1 ? `<label class="wide">Processo<select name="processId" id="noticeProcess">${processOptions(processes[0].id, processes)}</select></label>` : ''}<label class="wide">Mensagem para ${esc(client?.name || 'o cliente')}<textarea name="text" id="noticeText" rows="12" required>${esc(textFor(processes[0]))}</textarea></label></div><div class="toolbar-actions"><button type="button" class="secondary" id="noticeCopy">Copiar</button>${link ? '<button type="button" class="secondary" id="noticeWhats">Abrir no WhatsApp</button>' : ''}</div><p class="muted">${link ? '' : 'Cadastre o telefone do cliente com DDD para abrir direto no WhatsApp. '}A Central não envia nada sozinha. ${processes.length ? `Registre depois de enviar: ${kind === 'cobrança' ? 'fica guardado no processo e não conta como notícia do caso.' : 'é o registro que zera os dias sem notícia.'}` : 'Sem processo cadastrado, não há onde registrar o aviso.'}</p>`, processes.length ? async fd => {
    const text = ready(), processId = fd.get('processId') || processes[0].id;
    await saveCaseText(processId, `${NOTICE_PREFIX}${kind} ${todayIso()}.txt`, `Registrado em ${new Date().toISOString()} por ${state.session?.name || state.session?.username || ''}\n\n${text}`);
    toast('Aviso registrado no processo.');
    await refreshView();
  } : null, 'Registrar que avisei');
  const ready = () => { const text = $('#noticeText').value.trim(); if (!text) throw new Error('Escreva a mensagem.'); if (noticePending(text)) throw new Error('Complete ou apague o trecho entre colchetes.'); return text; };
  const guarded = fn => async () => { try { await fn(ready()); } catch (error) { toast(error.message); } };
  if ($('#noticeProcess')) $('#noticeProcess').onchange = e => { $('#noticeText').value = textFor(processes.find(p => p.id === e.target.value)); };
  $('#noticeCopy').onclick = guarded(async text => { try { await navigator.clipboard.writeText(text); toast('Mensagem copiada.'); } catch { $('#noticeText').select(); toast('Selecionei o texto. Copie pelo menu do aparelho.'); } });
  if ($('#noticeWhats')) $('#noticeWhats').onclick = guarded(text => { window.open(whatsappLink(client.phone, text), '_blank', 'noopener'); });
}

function openPublication() {
  const keyOf = onceKeys();
  let read = null, result = null;
  openModal('Colar publicação', `<div class="form-grid"><label class="wide">Texto da publicação<textarea name="text" id="pubText" rows="7" required></textarea></label></div><p><button type="button" class="primary" id="pubRead">Ler publicação</button></p><div id="pubFields" hidden>
    <div class="form-grid"><label class="wide">Processo<select name="processId" id="pubProcess"><option value="">Escolha</option>${processOptions()}</select></label>
    <label>Data<input type="date" name="dateValue"></label><label>Essa data é da<select name="dateKind"><option value="available">Disponibilização no diário</option><option value="published">Publicação</option></select></label>
    <label class="wide" id="pubFoundLabel">Prazos encontrados<select id="pubFound"></select></label>
    <label>Prazo em dias úteis<input type="number" name="days" min="1" max="180" step="1"></label><label class="check-line"><input type="checkbox" name="double"> Prazo em dobro</label>
    <label class="wide">Data-limite da tarefa<input type="date" name="dueDate"></label></div>
    <div id="pubDeadline"></div><h3>Confira no original</h3><ul id="pubNotes"></ul><h3>Tarefas a criar</h3><div id="pubTasks"></div></div>`, async fd => {
    if (!read) throw new Error('Toque em "Ler publicação" antes de registrar.');
    const processId = fd.get('processId'), process = state.processes.find(p => p.id === processId), dueDate = fd.get('dueDate'), today = todayIso();
    if (!process) throw new Error('Escolha o processo.');
    if (fd.get('days') && !dueDate) throw new Error('Informe a data-limite ou apague os dias.');
    if (dueDate && dueDate < today && !confirm('A data-limite já passou. Registrar mesmo assim?')) throw new Error('Confira a data-limite.');
    if (read.numbers.length && process.number && !read.numbers.some(n => sameNumber(n, process.number)) && !confirm('O número na publicação é diferente do número deste processo. Registrar mesmo assim?')) throw new Error('Confira o processo.');
    const base = { processId, owner: process.owner || '' };
    if (dueDate) await postOnce('/api/tasks', { ...base, title: `Prazo: publicação · ${process.number || process.title}`.slice(0, 220), priority: 'Alta', dueDate }, keyOf);
    for (const title of fd.getAll('task')) await postOnce('/api/tasks', { ...base, title, priority: 'Média', dueDate: title === CHECK_TASK ? today : result && result.target >= today && (!dueDate || result.target <= dueDate) ? result.target : dueDate || today }, keyOf);
    await saveCaseText(processId, `Publicação ${fd.get('dateValue') || today}.txt`, fd.get('text'));
    toast('Publicação guardada e tarefas criadas.');
    const client = state.clients.find(c => c.id === process.clientId);
    await refreshView();
    setTimeout(() => openNotice('publicação', client, [process], p => noticeTexts.publication({ name: client?.name, title: p.title, end: dueDate })), 0);
  }, 'Registrar');
  const CHECK_TASK = 'Conferir a publicação e o prazo nos autos', form = $('#modalForm'), field = name => form.querySelector(`[name=${name}]`);
  const count = () => {
    const out = $('#pubDeadline'), days = Number(field('days').value);
    // Só apaga a data que ela mesma calculou; a digitada à mão fica.
    if (result || days) field('dueDate').value = '';
    result = null; out.innerHTML = '';
    if (!days || !field('dateValue').value) return;
    try {
      const process = state.processes.find(p => p.id === field('processId').value), court = courtFromNumber(read.numbers[0] || process?.number);
      result = publicationDeadline({ dateKind: field('dateKind').value, dateValue: field('dateValue').value, days, double: field('double').checked, court });
      field('dueDate').value = result.end;
      const names = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
      out.innerHTML = `<p><strong>Limite seguro: ${date(result.end)}.</strong> ${result.total > 2 ? `Tente concluir até ${date(result.target)}.` : ''} Publicação em ${date(result.published)}, contagem desde ${date(result.start)}. ${result.courtEnd ? `Com o calendário do ${esc(court)}: ${date(result.courtEnd)}, se as suspensões forem comprovadas.` : 'Sem calendário do tribunal: feriado local não foi considerado.'}</p>
        <div class="deadline-months">${deadlineMonths(result.published, result).map(m => `<table class="deadline-month"><caption>${m.key.split('-').reverse().join('/')}</caption><thead><tr>${names.map(n => `<th>${n}</th>`).join('')}</tr></thead><tbody>${m.weeks.map(w => `<tr>${w.map(c => c ? `<td class="${c.kind ? `day-${c.kind}` : ''}">${c.day}</td>` : '<td></td>').join('')}</tr>`).join('')}</tbody></table>`).join('')}</div>
        <p class="muted">Contorno: publicação. Cor clara: dia contado. Cor forte: último dia. Não vale para prazo penal, em horas ou em dias corridos, nem para o que não para no recesso.</p>`;
    } catch (error) { out.innerHTML = `<p class="danger-text"><strong>${esc(error.message)}</strong></p>`; }
  };
  ['dateValue', 'dateKind', 'days', 'double', 'processId'].forEach(name => { field(name).onchange = count; });
  $('#pubText').oninput = () => { read = null; $('#pubFields').hidden = true; };
  $('#pubRead').onclick = () => {
    if (!$('#pubText').value.trim()) return toast('Cole o texto da publicação.');
    read = readPublication($('#pubText').value);
    const match = state.processes.find(p => read.numbers.some(n => sameNumber(n, p.number)));
    const notes = [...read.notes, ...(read.numbers.length && !match ? [`O processo ${read.numbers[0]} não está cadastrado com esse número. Escolha com cuidado ou cadastre antes.`] : []), 'A leitura é automática e pode errar. O que vale é o texto nos autos.'];
    $('#pubProcess').value = match?.id || '';
    field('dateValue').value = read.available || read.published || '';
    field('dateKind').value = read.available || !read.published ? 'available' : 'published';
    field('days').value = read.days || ''; field('double').checked = false; field('dueDate').value = ''; result = null;
    $('#pubFoundLabel').hidden = !read.deadlines.length;
    $('#pubFound').innerHTML = `<option value="">Escolha ou digite os dias abaixo</option>${read.deadlines.map((d, i) => `<option value="${i}" ${read.days && d.strong && d.value === read.days ? 'selected' : ''}>${d.value} ${esc(d.unit)}: …${esc(d.excerpt)}…</option>`).join('')}`;
    $('#pubNotes').innerHTML = notes.map(n => `<li>${esc(n)}</li>`).join('');
    $('#pubTasks').innerHTML = [CHECK_TASK, ...read.tasks].map((t, i) => `<label class="check-line"><input type="checkbox" name="task" value="${esc(t)}" ${i ? '' : 'checked'}> ${esc(t)}</label>`).join('');
    $('#pubFields').hidden = false;
    count();
  };
  $('#pubFound').onchange = e => {
    const d = read.deadlines[e.target.value];
    if (!d) return;
    field('days').value = d.unit === 'dias úteis' ? d.value : '';
    if (d.unit !== 'dias úteis') toast(`Prazo em ${d.unit}: preencha a data-limite à mão.`);
    count();
  };
}

function openExam(exam = null) {
  const input = (name, extra = '', cls = '') => `<label class="${cls}">${EXAM_FIELDS[name]}<input name="${name}" value="${esc(exam?.[name] || '')}" ${extra}></label>`;
  const select = (name, values) => `<label>${EXAM_FIELDS[name]}<select name="${name}">${values.map(v => `<option ${exam?.[name] === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
  const keyOf = onceKeys(), name = exam?.name || `${EXAM_PREFIX}${crypto.randomUUID().slice(0, 8)}.txt`;
  openModal(exam ? 'Atualizar perícia' : 'Nova perícia', `<div class="form-grid">${exam ? '' : `<label class="wide">Processo<select name="processId">${processOptions()}</select></label>`}${exam ? `<p class="wide"><strong>Perícia ${esc(exam.kind)}</strong></p>` : select('kind', EXAM_KINDS)}${select('status', EXAM_STATUSES)}${input('date', 'type="date"')}${input('time', 'type="time"')}${input('place', '', 'wide')}${input('expert')}${input('assistant')}${input('questionsDue', 'type="date"')}${input('reportDue', 'type="date"')}${input('notes', '', 'wide')}<p class="muted wide">Cada data preenchida vira uma tarefa. Se você mudar a data, a tarefa aberta muda junto. Os prazos são os que você informar: confira no despacho.</p></div>`, async fd => {
    const next = { ...exam, ...Object.fromEntries(fd) }, processId = exam?.processId || next.processId;
    if (next.status === 'Agendada' && !next.date) throw new Error('Informe a data do exame.');
    await saveCaseText(processId, name, examText(next, new Date().toISOString()));
    let stale = false;
    for (const field of Object.keys(EXAM_TASKS)) {
      const title = examTaskTitle(next.kind, field), open = state.tasks.find(t => t.processId === processId && t.title === title && t.status !== 'Concluída' && t.dueDate === exam?.[field]);
      if (EXAM_CLOSED.includes(next.status) || !next[field]) { if (open) stale = true; continue; }
      if (next[field] === exam?.[field]) continue;
      if (open) await api(`/api/tasks/${open.id}`, { method: 'PATCH', body: JSON.stringify({ dueDate: next[field] }) });
      else await postOnce('/api/tasks', { title, processId, priority: 'Alta', dueDate: next[field] }, keyOf);
    }
    toast(stale ? 'Perícia salva. Há tarefa antiga dela em aberto: conclua em Tarefas.' : 'Perícia salva.');
    await refreshView();
  }, 'Salvar perícia');
}

function openFeeSplit() {
  const keyOf = onceKeys();
  openModal('Parcelar honorários', `<div class="form-grid"><label>Cliente<select name="clientId" id="feeClient">${state.clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label><label>Processo<select name="processId" id="feeProcess"></select></label><label>Valor total (R$)<input name="total" placeholder="3.500,00" required></label><label>Parcelas<input name="count" type="number" min="1" max="60" step="1" required></label><label>Primeiro vencimento<input name="first" type="date" required></label><label class="wide">Descrição<input name="description" value="Honorários" maxlength="120" required></label></div><div id="feePreview"></div><p class="muted">As parcelas entram em Financeiro como "Faturado". Vencimento em dia que o mês não tem passa para o último dia do mês.</p>`, async fd => {
    const rows = plan(fd);
    for (const r of rows) await postOnce('/api/finance', { clientId: fd.get('clientId'), processId: fd.get('processId'), direction: 'Receita', category: 'Honorários fixos', status: 'Faturado', amount: r.amount, dueDate: r.dueDate, description: `${oneLine(fd.get('description'))}, parcela ${r.number} de ${rows.length}` }, keyOf);
    toast(`${qty(rows.length, 'parcela lançada', 'parcelas lançadas')}.`);
    await refreshView();
  }, 'Lançar parcelas');
  const form = $('#modalForm');
  const plan = fd => { const total = parseMoney(fd.get('total')); if (total === null) throw new Error('Escreva o valor assim: 3.500,00.'); return splitFee({ total, count: Number(fd.get('count')), first: fd.get('first') }); };
  const fill = () => { $('#feeProcess').innerHTML = `<option value="">Sem vínculo</option>${processOptions(null, state.processes.filter(p => p.clientId === $('#feeClient').value))}`; };
  $('#feeClient').onchange = fill; fill();
  ['total', 'count', 'first'].forEach(name => { form.querySelector(`[name=${name}]`).onchange = () => {
    try { $('#feePreview').innerHTML = `<p>${plan(new FormData(form)).map(r => `${r.number}ª: ${money(r.amount)} em ${date(r.dueDate)}`).join('<br>')}</p>`; } catch { $('#feePreview').innerHTML = ''; }
  }; });
}
