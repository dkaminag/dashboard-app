// Tela "Intimações" e consulta diária ao DJEN. Anexado ao app.js por build.mjs.
const DJEN_URL = 'https://comunicaapi.pje.jus.br/api/v1/comunicacao';
const DJEN_CHUNK_DAYS = 7, DJEN_MAX_ITEMS = 1000, DJEN_GAP_MS = 3000;
const djenDelay = ms => new Promise(resolve => setTimeout(resolve, ms));
const djenAddDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const djenDay = value => { const s = String(value || ''), br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s); return br ? `${br[3]}-${br[2]}-${br[1]}` : s.slice(0, 10); };

function djenItem(x) {
  return {
    id: x.id, hash: x.hash, number: x.numero_processo || x.numeroProcesso || x.numeroprocessocommascara, court: x.siglaTribunal, organ: x.nomeOrgao,
    kind: x.tipoComunicacao, document: x.tipoDocumento, date: djenDay(x.data_disponibilizacao || x.datadisponibilizacao),
    cancelled: x.ativo === false || Boolean(x.motivo_cancelamento || x.data_cancelamento)
  };
}

async function djenPage(params, { fetchFn, wait }, attempt = 0) {
  let res;
  try { res = await fetchFn(`${DJEN_URL}?${new URLSearchParams(params)}`, { headers: { Accept: 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000) }); }
  catch { res = null; }
  if (res?.status === 403) throw new Error('O DJEN recusou o acesso. Ele só aceita conexão do Brasil: use internet brasileira, sem VPN.');
  if (!res || res.status === 429 || res.status >= 500) {
    if (attempt < 1) { await wait(res?.status === 429 ? 60000 : 5000); return djenPage(params, { fetchFn, wait }, attempt + 1); }
    if (!res) throw new Error('Sem resposta do DJEN. Confira se a conexão é do Brasil, sem VPN, ou tente mais tarde.');
    throw new Error(res.status === 429 ? 'O DJEN limitou as consultas. Tente em alguns minutos.' : `O DJEN está com erro (${res.status}). Tente mais tarde.`);
  }
  let body; try { body = await res.json(); } catch { body = null; }
  if (!res.ok || body?.status !== 'success' || !Array.isArray(body.items) || !Number.isInteger(body.count)) throw new Error(`Resposta inesperada do DJEN (${res.status}).`);
  return body;
}

// Devolve o período inteiro ou lança erro: consulta pela metade nunca conta como feita.
async function djenCollect(oab, from, to, { fetchFn = fetch, wait = djenDelay } = {}) {
  const [, uf, number] = /^([A-Z]{2})(.+)$/.exec(oab);
  const items = [];
  let size = 100;
  for (let page = 1; ; page += 1) {
    const body = await djenPage({ numeroOab: number, ufOab: uf, dataDisponibilizacaoInicio: from, dataDisponibilizacaoFim: to, pagina: page, itensPorPagina: size }, { fetchFn, wait });
    if (body.count > DJEN_MAX_ITEMS) throw new Error(`Mais de ${DJEN_MAX_ITEMS} publicações da OAB ${oab} em uma semana. Consulte no site do DJEN.`);
    // O DJEN ignora filtro desconhecido sem avisar: se nenhum advogado confere, a lista não é desta OAB.
    const lawyers = body.items.flatMap(x => (x.destinatarioadvogados || []).map(d => d.advogado || {}));
    const digits = v => String(v || '').replace(/\D/g, '').replace(/^0+/, '');
    if (lawyers.length && !lawyers.some(a => digits(a.numero_oab) === digits(number) && String(a.uf_oab).toUpperCase() === uf)) throw new Error(`A resposta do DJEN não corresponde à OAB ${oab}.`);
    items.push(...body.items);
    if (items.length >= body.count) return items.map(djenItem);
    await wait(DJEN_GAP_MS);
    if (!body.items.length) {
      // Página grande demais volta vazia com total preenchido.
      if (page > 1 || size === 5) throw new Error('O DJEN não entregou todas as publicações. Consulte de novo.');
      size = size === 100 ? 50 : 5; page = 0;
    }
  }
}

let djenRunning = null;
function djenSync(options = {}) {
  djenRunning ??= (async () => {
    const wait = options.wait || djenDelay;
    const { today, oabs } = await api('/api/djen');
    let created = 0, first = true;
    for (const { oab, from } of oabs) {
      for (let start = from; start <= today; start = djenAddDays(start, DJEN_CHUNK_DAYS)) {
        const last = djenAddDays(start, DJEN_CHUNK_DAYS - 1), end = last < today ? last : today;
        if (!first) await wait(DJEN_GAP_MS);
        first = false;
        const items = await djenCollect(oab, start, end, options);
        created += (await api('/api/djen/import', { method: 'POST', body: JSON.stringify({ oab, from: start, to: end, items }) })).created;
      }
    }
    return created;
  })().finally(() => { djenRunning = null; });
  return djenRunning;
}

const djenCan = (...roles) => roles.includes(state.session?.role);

// Aviso na Visão geral: consulta uma vez por dia e deixa a falha à vista.
async function djenNotice() {
  const box = document.createElement('div');
  box.className = 'panel'; box.id = 'djenNotice';
  content.prepend(box);
  const show = (text, error = false) => { box.innerHTML = `<h3>Intimações do DJEN</h3><p class="${error ? 'error' : 'muted'}">${esc(text)}</p><button class="action-link">Abrir intimações</button>`; box.querySelector('button').onclick = () => navigate('djen'); };
  try {
    let status = await api('/api/djen');
    if (!status.oabs.length) return show('Nenhuma OAB cadastrada: as intimações não estão sendo consultadas.', true);
    if (status.oabs.some(o => !o.checkedToday)) {
      if (!djenCan('admin', 'lawyer', 'assistant')) return show('Ainda não consultado hoje.', true);
      show('Consultando o DJEN. Mantenha esta aba aberta.');
      await djenSync();
      status = await api('/api/djen');
    }
    show(`Consultado hoje. ${status.pending} aguardando revisão.`);
  } catch (error) { show(`Consulta de hoje não concluída. ${error.message}`, true); }
}

async function renderDjen() {
  await refreshCore();
  const d = await api('/api/djen');
  if (state.view !== 'djen') return;
  const processes = Object.fromEntries(state.processes.map(p => [p.id, p.title]));
  const review = djenCan('admin', 'lawyer');
  const checked = d.oabs.map(o => `${o.oab}: ${o.until ? `consultada até ${date(o.until)}` : 'ainda não consultada'}`).join(' · ');
  const rows = d.items.map(x => `<tr><td>${date(x.availableOn)}<br><small>${esc(x.oab)}</small></td><td><strong>${esc(x.number || 'Sem número')}</strong><br><small>${esc(processes[x.processId] || (processes[x.proposedProcessId] ? `sugerido: ${processes[x.proposedProcessId]}` : 'processo não cadastrado'))}</small></td><td>${esc(x.court)}<br><small>${esc(x.organ)}</small></td><td>${esc(x.kind)}<br><small>${esc(x.documentType)}</small>${x.cancelled ? '<br><span class="badge high">Cancelada</span>' : ''}</td><td><span class="badge">${esc(x.status)}</span></td><td>${x.sourceReference ? `<a href="${esc(x.sourceReference)}" target="_blank" rel="noopener noreferrer">Certidão</a> ` : ''}${review && x.status === 'Pendente' ? `<button class="action-link djen-review" data-id="${x.id}">Revisar</button>` : ''}</td></tr>`).join('');
  content.innerHTML = `<div class="toolbar"><div><span class="badge">${d.pending} pendente(s)</span></div><div>${review ? '<button id="djenOabs" class="secondary">OABs</button> ' : ''}${djenCan('admin', 'lawyer', 'assistant') && d.oabs.length ? '<button id="djenRun" class="primary">Consultar agora</button>' : ''}</div></div><div class="panel"><p class="muted">${esc(checked || 'Cadastre a OAB para começar.')}</p><p class="muted">A data é a da disponibilização, não a da publicação. O prazo sugerido na revisão depende dos dias que você informar: confira a certidão e os autos. A consulta não substitui o acompanhamento do Domicílio Judicial e dos sistemas dos tribunais.</p>${rows ? `<div class="table-wrap"><table><thead><tr><th>Disponibilizada</th><th>Processo</th><th>Tribunal</th><th>Tipo</th><th>Situação</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty">Nenhuma intimação registrada.</div>'}</div>`;
  if ($('#djenOabs')) $('#djenOabs').onclick = () => openDjenOabs(d.oabs);
  if ($('#djenRun')) $('#djenRun').onclick = async event => {
    event.target.disabled = true; event.target.textContent = 'Consultando…';
    let message;
    try { message = `Consulta concluída: ${await djenSync()} nova(s).`; } catch (error) { message = error.message; }
    if (state.view === 'djen') await renderDjen();
    toast(message);
    if (state.view === 'djen') { const p = document.createElement('p'); p.id = 'djenResult'; p.textContent = message; content.querySelector('.panel').prepend(p); }
  };
  $$('.djen-review').forEach(b => { b.onclick = () => openDjenReview(d.items.find(x => x.id === b.dataset.id)); });
}

function openDjenOabs(oabs) {
  openModal('OABs consultadas', `<div class="form-grid"><label class="wide">Uma por linha<textarea name="oabs" placeholder="PR 12345">${esc(oabs.map(o => o.oab).join('\n'))}</textarea></label><p class="muted wide">A busca do DJEN é exata. Se o tribunal cadastrou a inscrição com letra no fim, inclua também essa forma, como PR 12345-A. A primeira consulta cobre 30 dias.</p></div>`, async fd => {
    await api('/api/djen/oabs', { method: 'PUT', body: JSON.stringify({ oabs: String(fd.get('oabs')).split(/[\n,;]+/).filter(x => x.trim()) }) });
    toast('OABs salvas.'); renderDjen();
  });
}

function openDjenReview(item) {
  openModal('Revisar intimação', `<div class="form-grid"><p class="wide"><strong>${esc(item.number || 'Sem número')}</strong><br><span class="muted">${esc(item.court)} · ${esc(item.organ)} · disponibilizada em ${date(item.availableOn)}</span></p><label>Decisão<select name="decision"><option value="Vincular">Vincular ao processo</option><option value="Descartar" ${state.processes.length ? '' : 'selected'}>Arquivar sem vínculo</option></select></label><label>Processo<select name="processId"><option value="">Selecione</option>${state.processes.map(p => `<option value="${p.id}" ${p.id === item.proposedProcessId ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select></label>${item.cancelled ? '<p class="wide">Publicação cancelada: sem sugestão de prazo.</p>' : '<label>Prazo em dias úteis (opcional)<input name="days" type="number" min="1" max="180" step="1" placeholder="Leia na intimação"></label><label>Criar tarefa para<input name="dueDate" type="date"></label><p class="wide" id="djenDeadline">Informe os dias já com eventual contagem em dobro. O sistema não lê o prazo na intimação.</p>'}<label class="wide">Providência ou nota<textarea name="reviewNote"></textarea></label><p class="muted wide">A decisão fica na auditoria e não pode ser alterada.</p></div>`, async fd => {
    const { days, dueDate, ...review } = Object.fromEntries(fd);
    if (days && !dueDate) throw new Error('Informe a data da tarefa ou apague os dias.');
    if (dueDate && review.decision !== 'Vincular') throw new Error('Para criar a tarefa, vincule ao processo.');
    if (dueDate && !review.processId) throw new Error('Selecione o processo.');
    // A tarefa vem primeiro: se a revisão falhar, repetir não duplica nem deixa o prazo sem tarefa.
    if (dueDate) await api('/api/tasks', { method: 'POST', headers: { 'Idempotency-Key': `djen-${item.id}-${dueDate}` }, body: JSON.stringify({ title: `Prazo: ${review.reviewNote || item.kind} · ${item.number || 'sem número'}`.slice(0, 220), processId: review.processId, priority: 'Alta', dueDate }) });
    await api(`/api/evidence/${item.id}/review`, { method: 'PATCH', body: JSON.stringify(review) });
    toast(dueDate ? 'Revisão registrada e tarefa criada.' : 'Revisão registrada.'); renderDjen();
  }, 'Registrar decisão');
  const days = $('#modalForm [name=days]');
  if (days) days.oninput = () => {
    const due = $('#modalForm [name=dueDate]'), text = $('#djenDeadline');
    due.value = '';
    if (!days.value) { text.textContent = 'Informe os dias já com eventual contagem em dobro. O sistema não lê o prazo na intimação.'; return; }
    try {
      const r = prazoSuggest(item.availableOn, Number(days.value), item.court || '');
      due.value = r.end;
      text.innerHTML = `Publicação em ${date(r.published)}, contagem desde ${date(r.start)}. <strong>Limite seguro: ${date(r.end)}.</strong> ${r.courtEnd ? `Com o calendário do ${esc(item.court)}: ${date(r.courtEnd)}, se as suspensões forem comprovadas.` : `Sem calendário do ${esc(item.court || 'tribunal')} para o período.`} Confirme nos autos. Não vale para prazo penal, em horas ou em dias corridos, nem para intimação feita por outro meio.`;
    } catch (error) { text.textContent = error.message; }
  };
}
