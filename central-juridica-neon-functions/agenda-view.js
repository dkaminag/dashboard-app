// Calendário, busca geral e menu "Novo". Anexado ao app.js por build.mjs.
async function renderCalendar() {
  await refreshCore();
  const today = todayIso(); state.month ||= today.slice(0, 7); state.day ||= today;
  const byDay = new Map(); for (const x of dueItems()) byDay.set(x.date, [...(byDay.get(x.date) || []), x]);
  const name = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${state.month}-01T00:00:00Z`));
  const day = iso => {
    const items = byDay.get(iso) || [], mark = dayMark(iso), late = items.length && iso < today;
    return `<button class="day ${iso.slice(0, 7) === state.month ? '' : 'out'} ${mark ? 'off' : ''} ${iso === today ? 'today' : ''} ${iso === state.day ? 'picked' : ''} ${late ? 'late' : ''}" data-day="${iso}" ${items.length ? `data-n="${items.length}"` : ''} aria-label="${date(iso)}, ${qty(items.length, 'compromisso')}${mark ? `, ${mark.toLowerCase()}` : ''}"><b>${Number(iso.slice(8))}</b>${items.slice(0, 3).map(x => `<span class="chip ${late ? 'late' : ''}">${esc(x.title)}</span>`).join('')}${items.length > 3 ? `<small>mais ${items.length - 3}</small>` : !items.length && mark === 'Feriado' ? '<small>Feriado</small>' : ''}</button>`;
  };
  content.innerHTML = `<div class="toolbar"><div class="toolbar-actions"><button class="icon-button" id="monthBack" aria-label="Mês anterior">${icon('left')}</button><button class="icon-button" id="monthNext" aria-label="Próximo mês">${icon('right')}</button><h3>${name[0].toUpperCase()}${name.slice(1)}</h3></div><div class="toolbar-actions"><button class="secondary" id="monthToday">Hoje</button><button class="secondary" id="calendarFile">Levar para a agenda</button></div></div>
    <div class="calendar">${['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => `<div class="dow">${d}</div>`).join('')}${monthGrid(state.month).map(day).join('')}</div>
    <p class="muted">Fundo amarelado: feriado nacional ou suspensão de prazos de 20/12 a 20/01. Feriado local não aparece.</p>
    <div class="panel"><div class="toolbar"><h3>${date(state.day)}</h3>${canWrite() ? '<button class="primary" id="dayTask">Nova tarefa neste dia</button>' : ''}</div><div class="list">${(byDay.get(state.day) || []).map(x => dueCard(x, today)).join('') || `<div class="empty">${dayMark(state.day) || 'Nada marcado neste dia.'}</div>`}</div></div>`;
  const go = month => { state.month = month; refreshView(); };
  $('#monthBack').onclick = () => go(monthShift(state.month, -1)); $('#monthNext').onclick = () => go(monthShift(state.month, 1));
  $('#monthToday').onclick = () => { state.day = today; go(today.slice(0, 7)); };
  $('#calendarFile').onclick = () => downloadCalendar(dueItems());
  $$('.day').forEach(b => { b.onclick = () => { state.day = b.dataset.day; if (state.day.slice(0, 7) !== state.month) state.month = state.day.slice(0, 7); refreshView(); }; });
  if ($('#dayTask')) $('#dayTask').onclick = () => openTaskForm(null, '', state.day);
  bindProcessLinks(); bindTaskState();
}

// ---------- Busca geral ----------
const searchBox = $('#searchBox');
async function openSearch() {
  if (!state.session || searchBox.open) return;
  if (modal.open) return;
  searchBox.innerHTML = `<div class="search-field">${icon('search')}<input type="search" id="searchInput" aria-label="Buscar" placeholder="Processo, cliente, tarefa, documento ou tela" autocomplete="off"><button type="button" class="action-link" id="searchClose">Fechar</button></div><div class="search-results" id="searchOut"><p class="empty">Digite um nome ou parte do número do processo.</p></div>`;
  searchBox.showModal();
  const input = $('#searchInput'), out = $('#searchOut'), screens = Object.entries(VIEWS).filter(([v]) => !['process', 'evidence'].includes(v) && canSee(v)).map(([view, [title]]) => ({ view, title }));
  let flat = [], at = 0;
  const pick = x => {
    searchBox.close();
    if (x.view) return navigate(x.view, { id: x.id || '' });
    if (x.client) return openClient(x.client);
    if (x.task) return openTaskForm(state.tasks.find(t => t.id === x.task));
    if (x.document) window.open(`/api/documents/${encodeURIComponent(x.document)}/content`, '_blank', 'noopener');
  };
  const mark = () => $$('button', out).forEach((b, i) => { b.classList.toggle('on', i === at); if (i === at) b.scrollIntoView({ block: 'nearest' }); });
  const draw = () => {
    const groups = searchItems(input.value, { ...state, screens }); flat = groups.flatMap(g => g.items); at = 0;
    out.innerHTML = groups.map(g => `<h4>${g.name}</h4>${g.items.map(x => `<button type="button">${icon(x.icon)}<span>${esc(x.title)}</span>${x.note ? `<small>${esc(x.note)}</small>` : ''}</button>`).join('')}`).join('') || `<p class="empty">${input.value.trim() ? 'Nada encontrado. Tente parte do nome ou do número.' : 'Digite um nome ou parte do número do processo.'}</p>`;
    $$('button', out).forEach((b, i) => { b.onclick = () => pick(flat[i]); }); mark();
  };
  input.oninput = draw;
  // Esc em campo de busca só limparia o texto; aqui fecha.
  searchBox.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); searchBox.close(); } else if (['ArrowDown', 'ArrowUp'].includes(e.key) && flat.length) { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length; mark(); } else if (e.key === 'Enter' && flat[at] && e.target === input) { e.preventDefault(); pick(flat[at]); } };
  $('#searchClose').onclick = () => searchBox.close();
  searchBox.onclick = e => { if (e.target === searchBox) searchBox.close(); };
  input.focus();
  try { const [, r] = await Promise.all([refreshCore(), api('/api/documents')]); state.documents = r.documents.filter(d => d.name !== CASE_LIST_NAME && DOC_KIND(d.name) === 'file'); if (input.value) draw(); } catch (error) { if (!error.handled) toast(error.message); }
}
$('#searchOpen').onclick = openSearch;
document.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); } else if (e.key === '/' && !typing && !modal.open) { e.preventDefault(); openSearch(); }
});

// ---------- Novo ----------
const NEW_ITEMS = [
  ['check-list', 'Tarefa ou prazo', () => openTaskForm()], ['scale', 'Processo', () => openProcessForm()], ['users', 'Cliente', () => openClientForm()], ['bell', 'Colar publicação', () => openPublication()],
  ['upload', 'Guardar documento', () => openDocumentForm()], ['wallet', 'Lançamento financeiro', () => openFinanceForm(), 'finance'], ['refresh', 'Importar planilha', () => openImport()]
];
$('#newMenu').ontoggle = () => {
  if (!$('#newMenu').open) return;
  const items = NEW_ITEMS.filter(x => !x[3] || canSee(x[3]));
  $('#newList').innerHTML = items.map(([i, label]) => `<button type="button">${icon(i)}${label}</button>`).join('');
  $$('#newList button').forEach((b, i) => { b.onclick = act(async () => { $('#newMenu').open = false; await refreshCore(); items[i][2](); }); });
};
document.addEventListener('click', e => { if ($('#newMenu').open && !e.target.closest('#newMenu')) $('#newMenu').open = false; });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#newMenu').open) { $('#newMenu').open = false; $('#newMenu summary').focus(); } });
