// Tela "Intimações": consulta diária ao DJEN, fila por processo e revisão. Anexado ao app.js por build.mjs.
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

// Devolve o período inteiro ou lança erro: consulta pela metade nunca conta como feita. A busca é por OAB ou por { name }.
async function djenCollect(target, from, to, options) {
  if (!target?.name) return djenPages(target, from, to, options);
  const found = new Map();
  for (const [i, term] of searchNames(target.name).entries()) {
    if (i) await (options?.wait || djenDelay)(DJEN_GAP_MS);
    for (const x of await djenPages({ name: target.name, term }, from, to, options)) found.set(x.id, x);
  }
  return [...found.values()];
}
async function djenPages(target, from, to, { fetchFn = fetch, wait = djenDelay } = {}) {
  const name = target?.name || '', oab = name ? '' : target, label = name || `OAB ${oab}`, [, uf, number] = name ? [] : /^([A-Z]{2})(.+)$/.exec(oab);
  const parties = x => (x.destinatarios || []).map(d => d?.nome).filter(Boolean);
  // Publicação sem as partes não dá para descartar: segue para a advogada conferir.
  const mine = x => !parties(x).length || parties(x).some(n => nameMatches(n, name));
  const items = [];
  let size = 100;
  for (let page = 1; ; page += 1) {
    const body = await djenPage({ ...(name ? { nomeParte: target.term } : { numeroOab: number, ufOab: uf }), dataDisponibilizacaoInicio: from, dataDisponibilizacaoFim: to, pagina: page, itensPorPagina: size }, { fetchFn, wait });
    if (body.count > DJEN_MAX_ITEMS) throw new Error(`Mais de ${DJEN_MAX_ITEMS} publicações de ${label} em uma semana. Consulte no site do DJEN.`);
    // O DJEN ignora filtro desconhecido sem avisar: se nenhum advogado confere, a lista não é desta OAB.
    const lawyers = body.items.flatMap(x => (x.destinatarioadvogados || []).map(d => d.advogado || {}));
    const digits = v => String(v || '').replace(/\D/g, '').replace(/^0+/, '');
    if (name && page === 1 && body.items.length && !body.items.some(x => !parties(x).length || parties(x).some(n => nameNear(n, name)))) throw new Error(`A resposta do DJEN não corresponde a ${name}. Confira a razão social no cadastro do cliente.`);
    if (!name && lawyers.length && !lawyers.some(a => digits(a.numero_oab) === digits(number) && String(a.uf_oab).toUpperCase() === uf)) throw new Error(`A resposta do DJEN não corresponde à OAB ${oab}.`);
    items.push(...body.items);
    if (items.length >= body.count) return (name ? items.filter(mine) : items).map(djenItem);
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
    const { today, oabs, watches = [] } = await api('/api/djen');
    // As OABs vêm primeiro. Empresa que falha não derruba as outras nem a consulta das advogadas.
    const periods = [...oabs, ...watches].flatMap(({ oab, clientId, name, from }) => {
      const list = [];
      for (let start = from; start <= today; start = djenAddDays(start, DJEN_CHUNK_DAYS)) {
        const last = djenAddDays(start, DJEN_CHUNK_DAYS - 1);
        list.push({ oab, clientId, name, from: start, to: last < today ? last : today });
      }
      return list;
    });
    let created = 0; const failed = new Map();
    for (const [i, { oab, clientId, name, from, to }] of periods.entries()) {
      if (failed.has(clientId)) continue;
      if (i) await wait(DJEN_GAP_MS);
      options.step?.(i + 1, periods.length);
      try {
        const items = await djenCollect(clientId ? { name } : oab, from, to, options);
        created += (await api('/api/djen/import', { method: 'POST', body: JSON.stringify({ ...(clientId ? { watch: clientId } : { oab }), from, to, items }) })).created;
      } catch (error) { if (!clientId || error.handled) throw error; failed.set(clientId, `${name}: ${error.message}`); }
    }
    options.failed?.([...failed.values()]);
    return created;
  })().finally(() => { djenRunning = null; });
  return djenRunning;
}

// O texto vem direto do DJEN para o navegador do advogado, na hora da revisão. Não passa pelo servidor nem fica gravado.
async function djenTexts(items, { fetchFn = fetch, wait = () => djenDelay(1500), toText = djenText } = {}) {
  const days = items.map(x => x.availableOn).sort();
  const body = await djenPage({ numeroProcesso: onlyDigits(items[0].number), dataDisponibilizacaoInicio: days[0], dataDisponibilizacaoFim: days.at(-1), pagina: 1, itensPorPagina: 100 }, { fetchFn, wait });
  // O DJEN ignora filtro desconhecido sem avisar: só vale o que tem o mesmo código da certidão já registrada.
  const byHash = new Map(body.items.filter(x => x.hash).map(x => [String(x.hash), x]));
  return new Map(items.flatMap(x => {
    const raw = byHash.get(/comunicacao\/([\w-]+)\/certidao$/.exec(x.sourceReference || '')?.[1]);
    const parties = (Array.isArray(raw?.destinatarios) ? raw.destinatarios : []).map(p => ({ name: oneLine(p?.nome), side: String(p?.polo || '').toUpperCase().charAt(0) })).filter(p => p.name);
    return raw ? [[x.id, { text: toText(raw.texto), parties }]] : [];
  }));
}

function djenText(html) {
  // Documento inerte: não executa script nem carrega imagem. A tela só recebe o texto, escapado.
  const doc = new DOMParser().parseFromString(String(html || '').replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, '\n$&'), 'text/html');
  doc.querySelectorAll('script,style').forEach(n => n.remove());
  return doc.body.textContent.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Pendentes por processo, começando pela publicação mais antiga. O processo é procurado a cada leitura:
// cadastrado depois da consulta, ele também é reconhecido.
function djenQueue(items, processes, today) {
  const byNumber = new Map(processes.map(p => [onlyDigits(p.number), p]).filter(([n]) => n.length === 20)), groups = new Map();
  for (const x of items) {
    if (x.status !== 'Pendente') continue;
    const digits = onlyDigits(x.number), key = digits || x.id;
    if (!groups.has(key)) groups.set(key, { key, number: x.number || '', court: x.court || '', items: [], process: byNumber.get(digits) || processes.find(p => p.id === x.proposedProcessId) || null });
    groups.get(key).items.push(x);
  }
  return [...groups.values()].map(g => {
    g.items.sort((a, b) => a.availableOn.localeCompare(b.availableOn));
    const live = g.items.filter(x => !x.cancelled), kinds = plain(live.map(x => `${x.kind} ${x.documentType}`).join(' '));
    g.first = (live[0] || g.items[0]).availableOn;
    g.watched = [...new Set(g.items.map(x => x.watchClientId).filter(Boolean))];
    g.organs = [...new Set(g.items.map(x => x.organ).filter(Boolean))];
    g.labor = /^(TRT|TST)/.test(g.court);
    g.criminal = /crimin|\bpena(l|is)\b|\bjuri\b|violencia domestica/.test(plain(g.organs.join(' ')));
    // Pauta e lista de distribuição não abrem prazo; o que importa na pauta é a data da sessão.
    const notice = live.find(x => !/^(pauta|lista)/.test(plain(x.kind)));
    const limits = notice ? (g.labor ? [5, 8] : [5, 10, 15]).map(days => ({ days, end: prazoSuggest(notice.availableOn, days).end })) : [];
    g.late = Boolean(limits.length) && limits[0].end < today;
    g.limits = g.criminal ? [] : limits; // prazo penal corre em dias corridos: esta conta não serve
    g.flags = [g.watched.length && !g.process && ['Empresa vigiada', 'high'], g.late && ['Prazo curto pode ter vencido', 'high'], live.length < g.items.length && ['Há cancelada', 'high'], /sentenca|acordao/.test(kinds) && ['Sentença ou acórdão', 'mid'], /pauta/.test(kinds) && ['Pauta de julgamento', 'mid'], g.criminal && ['Criminal', 'mid']].filter(Boolean);
    return g;
  }).sort((a, b) => a.first.localeCompare(b.first) || b.items.length - a.items.length || a.key.localeCompare(b.key));
}

// Lista vazia só tranquiliza quando a consulta de hoje terminou para todas as OABs.
function djenInfo({ oabs }, error = '') {
  const names = list => list.map(o => o.oab).join(', '), never = oabs.filter(o => !o.until), late = oabs.filter(o => o.until && !o.checkedToday);
  const seen = oabs.filter(o => o.until).map(o => `${o.oab} até ${date(o.until)}`).join(' · '), covered = seen ? ` Já consultado: ${seen}.` : ' Nada foi consultado ainda, então a lista vazia não quer dizer que não há intimação.';
  if (!oabs.length) return { ok: false, text: 'Nenhuma OAB cadastrada: as intimações não estão sendo consultadas.' };
  if (error) return { ok: false, text: `A consulta não terminou. ${error}${covered}` };
  if (never.length) return { ok: false, text: `Falta a primeira consulta de ${names(never)}.${covered}` };
  if (late.length) return { ok: false, text: `Falta consultar hoje.${covered}` };
  return { ok: true, text: `Consulta de hoje feita: ${names(oabs)}.` };
}

// Empresas vigiadas têm aviso próprio: a falha delas não some atrás da consulta das OABs que deu certo.
function djenWatchInfo({ watches = [] }, failed = []) {
  if (!watches.length) return null;
  if (failed.length) return { ok: false, text: `Vigilância incompleta. ${failed.join(' ')}` };
  const late = watches.filter(w => !w.checkedToday);
  return late.length ? { ok: false, text: `Falta consultar hoje pelo nome: ${late.map(w => w.name).join(', ')}.` } : { ok: true, text: `Consultadas hoje pelo nome: ${watches.map(w => w.name).join(', ')}.` };
}
const djenPending = d => [...d.oabs, ...(d.watches || [])].some(x => !x.checkedToday);
const djenOptions = () => ({ step: djenStep, failed: list => { state.djenWatchFailed = list; if (list.length) state.djenFailedAt = Date.now(); } });

const djenCan = (...roles) => roles.includes(state.session?.role);
const djenKind = x => [x.kind, plain(x.documentType) === plain(x.kind) ? '' : x.documentType].filter(Boolean).join(' · ');
const djenStep = (i, n) => $$('[data-djen-step]').forEach(e => { e.className = 'muted'; e.textContent = `Consultando o DJEN: parte ${i} de ${n}. Mantenha esta aba aberta.`; });

// Número no menu: vermelho quando há processo com prazo curto que pode ter vencido.
function djenCount(d) { setCount('djen', d.pending, djenQueue(d.items, state.processes, d.today).some(g => g.late)); }

// Quadro na tela Hoje: consulta uma vez por dia e deixa a falha à vista.
async function djenNotice() {
  const box = $('#djenSlot');
  if (!box) return;
  box.className = 'panel'; box.id = 'djenNotice';
  const show = (text, error = false) => { box.innerHTML = `<h3>Intimações</h3><p data-djen-step class="${error ? 'danger-text' : 'muted'}">${esc(text)}</p><button class="${error ? 'primary' : 'secondary'}" data-go="djen">Abrir intimações</button>`; };
  let d = null;
  try {
    d = await api('/api/djen');
    if (!d.oabs.length && !d.watches.length) return show(djenInfo(d).text, true);
    if (djenPending(d)) {
      if (!djenCan('admin', 'lawyer', 'assistant')) return show(djenInfo(d).text, true);
      // Concluir uma tarefa redesenha esta tela: uma consulta que acabou de falhar espera dez minutos ou o botão de Intimações.
      if ((state.djenError || state.djenWatchFailed?.length) && Date.now() - state.djenFailedAt < 600000) { djenCount(d); return show(state.djenError ? djenInfo(d, state.djenError).text : djenWatchInfo(d, state.djenWatchFailed).text, true); }
      show('Consultando o DJEN. Mantenha esta aba aberta.');
      state.djenError = '';
      await djenSync(djenOptions());
      d = await api('/api/djen');
    }
    djenCount(d);
    const late = djenQueue(d.items, state.processes, d.today).filter(g => g.late).length;
    const watch = djenWatchInfo(d, state.djenWatchFailed);
    if (!d.oabs.length || (watch && !watch.ok)) return show(`${d.oabs.length ? '' : `${djenInfo(d).text} `}${watch?.text || ''}${d.pending ? ` Há ${d.pending} para revisar.` : ''}`, true);
    show(d.pending ? `Consultado hoje. ${d.pending} para revisar${late ? `; em ${qty(late, 'processo')}, um prazo curto pode ter vencido` : ''}.` : 'Consultado hoje. Nada para revisar.', late > 0);
  } catch (error) {
    state.djenError = error.message; state.djenFailedAt = Date.now();
    show(`Consulta de hoje não concluída. ${error.message}${d?.pending ? ` Há ${d.pending} para revisar.` : ''}`, true);
  }
}

async function djenConsult() {
  const button = $('#djenRun');
  if (button) { button.disabled = true; button.textContent = 'Consultando…'; }
  state.djenError = '';
  try { const created = await djenSync(djenOptions()); toast(created ? `${qty(created, 'intimação nova', 'intimações novas')}.` : 'Consulta feita. Nenhuma intimação nova.'); }
  catch (error) { state.djenError = error.message; state.djenFailedAt = Date.now(); }
  if (state.view === 'djen') await renderDjen({ auto: false });
}

function djenRow(g, today, review) {
  const kinds = new Map();
  for (const x of g.items) { const label = `${date(x.availableOn)} · ${djenKind(x)}`; kinds.set(label, [...(kinds.get(label) || []), x]); }
  const publications = [...kinds].map(([label, xs]) => { const text = `${esc(label)}${xs.length > 1 ? ` (${xs.length})` : ''}`, link = xs[0].sourceReference; return `<li>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text}</li>`; }).join('');
  const limits = g.limits.map(l => `<li${l.end < today ? ' class="danger-text"' : ''}>${l.days} dias úteis: ${date(l.end)}${l.end < today ? ' (passou)' : ''}</li>`).join('');
  return `<tr><td><strong>${esc(g.number || 'Sem número')}</strong><br>${g.process ? `<button class="action-link process-open" data-id="${esc(g.process.id)}">${esc(g.process.title)}</button>` : '<small>processo não cadastrado</small>'}<div class="flags">${g.flags.map(([text, tone]) => `<span class="badge ${tone}">${text}</span>`).join('')}</div></td><td>${esc(g.court)}<br><small>${esc(g.organs.join('; '))}</small></td><td><ul class="plain-list">${publications}</ul></td><td>${limits ? `<ul class="plain-list">${limits}</ul>` : g.criminal ? 'Prazo penal: conte em dias corridos, nos autos.' : g.flags.some(([text]) => text.startsWith('Pauta')) ? 'Veja a data da sessão na pauta.' : '—'}</td><td>${review ? `<button class="primary djen-review" data-key="${esc(g.key)}">Revisar</button>` : ''}</td></tr>`;
}

async function renderDjen({ auto = true } = {}) {
  const [d] = await Promise.all([api('/api/djen'), refreshCore()]);
  if (state.view !== 'djen') return;
  const ask = djenCan('admin', 'lawyer', 'assistant'), review = djenCan('admin', 'lawyer');
  djenCount(d);
  const queue = state.djenQueue = djenQueue(d.items, state.processes, d.today), reviewed = d.items.filter(x => x.status !== 'Pendente');
  const late = queue.filter(g => g.late).length, listed = queue.reduce((n, g) => n + g.items.length, 0), info = djenInfo(d, state.djenError), titles = Object.fromEntries(state.processes.map(p => [p.id, p.title]));
  content.innerHTML = `<div class="toolbar"><div>${d.pending || info.ok ? `<strong>${d.pending} para revisar</strong>${queue.length ? ` em ${qty(queue.length, 'processo')}` : ''}` : '<strong>Consulta pendente</strong>'}${late ? ` <span class="badge high">${late} com prazo curto que pode ter vencido</span>` : ''}</div><div class="toolbar-actions">${review ? '<button id="djenOabs" class="secondary">OABs</button>' : ''}${ask && (d.oabs.length || d.watches.length) ? '<button id="djenRun" class="primary">Consultar agora</button>' : ''}</div></div>
    <div class="panel"><p id="djenState" role="status" data-djen-step class="${info.ok ? 'muted' : 'danger-text'}">${esc(info.text)}</p><details><summary>Como ler esta lista</summary><p class="muted">Cada linha é um processo, do mais antigo para o mais novo. Os limites são referência: contam da intimação mais antiga e só descontam feriado nacional e a suspensão de 20/12 a 20/01. Vale o prazo escrito na intimação. Esta consulta não substitui o Domicílio Judicial nem os sistemas dos tribunais.</p></details></div>
    ${watchPanel(d)}
    <div class="panel">${queue.length ? `<input id="djenSearch" class="search" type="search" aria-label="Buscar intimação" placeholder="Número, vara ou processo" value="${esc(state.djenSearch || '')}"><div id="djenList"></div>${listed < d.pending ? `<p class="danger-text">Mostrando as ${listed} mais antigas de ${d.pending}. As outras aparecem conforme você revisa.</p>` : ''}` : `<div class="empty">${info.ok ? 'Nada para revisar.' : 'A lista aparece depois da consulta.'}</div>`}</div>
    ${reviewed.length ? `<details class="panel" id="djenDone"><summary>Já revisadas (${reviewed.length})</summary><div class="table-wrap"><table><thead><tr><th>Disponibilizada</th><th>Processo</th><th>Tipo</th><th>Decisão</th><th>Nota</th></tr></thead><tbody>${reviewed.map(x => `<tr><td>${date(x.availableOn)}</td><td><strong>${esc(x.number || 'Sem número')}</strong><br><small>${esc(titles[x.processId] || '')}</small></td><td>${esc(djenKind(x))}</td><td><span class="badge">${esc(x.status)}</span></td><td>${esc(x.reviewNote || '—')}</td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
  const draw = () => {
    const raw = state.djenSearch = $('#djenSearch').value, q = plain(raw), n = onlyDigits(raw);
    const rows = queue.filter(g => !q || plain(`${g.court} ${g.organs.join(' ')} ${g.process?.title || ''} ${g.flags.join(' ')}`).includes(q) || (n.length > 3 && g.key.includes(n)));
    $('#djenList').innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Processo</th><th>Onde</th><th>Publicações</th><th>Limite de referência</th><th></th></tr></thead><tbody>${rows.map(g => djenRow(g, d.today, review)).join('')}</tbody></table></div>` : '<div class="empty">Nenhuma intimação com esse texto.</div>';
    $$('.djen-review').forEach(b => { b.onclick = () => openDjenReview(b.dataset.key); }); bindProcessLinks();
  };
  if ($('#djenSearch')) { $('#djenSearch').oninput = draw; draw(); }
  bindWatchPanel();
  if ($('#djenOabs')) $('#djenOabs').onclick = () => openDjenOabs(d.oabs);
  const consult = () => djenConsult().catch(error => { if (!error.handled) toast(error.message); });
  if ($('#djenRun')) $('#djenRun').onclick = consult;
  // Abrir a tela ou salvar uma OAB nova já consulta. Depois de uma falha, só pelo botão.
  if (auto && ask && djenPending(d) && !state.djenError && !state.djenWatchFailed?.length) consult();
}

function openDjenOabs(oabs) {
  openModal('OABs consultadas', `<div class="form-grid"><label class="wide">Uma por linha<textarea name="oabs" placeholder="PR 12345">${esc(oabs.map(o => o.oab).join('\n'))}</textarea></label><p class="muted wide">Ao salvar, a consulta começa sozinha e cobre os últimos 30 dias. A busca do DJEN é exata: se o tribunal cadastrou a inscrição com letra no fim, inclua também essa forma, como PR 12345-A.</p></div>`, async fd => {
    await api('/api/djen/oabs', { method: 'PUT', body: JSON.stringify({ oabs: String(fd.get('oabs')).split(/[\n,;]+/).filter(x => x.trim()) }) });
    state.djenError = '';
    toast('OABs salvas.'); await renderDjen();
  });
}

function openDjenReview(key) {
  const g = (state.djenQueue || []).find(x => x.key === key);
  if (!g) return;
  const saved = new Set(), hint = 'Se houver prazo, informe os dias já com eventual contagem em dobro.';
  openModal('Revisar intimação', `<p><strong>${esc(g.number || 'Sem número')}</strong><br><span class="muted">${esc([g.court, g.organs.join('; ')].filter(Boolean).join(' · '))}</span></p>
    ${g.watched.length ? `<p id="watchNote"><strong>Encontrada pelo nome de ${esc(g.watched.map(id => state.clients.find(c => c.id === id)?.name || 'empresa vigiada').join(', '))}.</strong> Pode ser outra empresa com nome parecido: confira as partes antes de vincular.</p>` : ''}
    ${g.items.map(x => `<div class="check-line"><label class="check-line"><input type="checkbox" name="item" value="${esc(x.id)}" ${x.availableOn === g.first ? 'checked' : ''}> ${date(x.availableOn)} · ${esc(djenKind(x))}${x.cancelled ? ' · cancelada' : ''}</label>${x.sourceReference ? `<a href="${esc(x.sourceReference)}" target="_blank" rel="noopener noreferrer">Certidão</a>` : ''}</div>`).join('')}
    ${g.items.length > 1 ? '<p class="muted">Marque só o que esta decisão resolve. O resto continua pendente.</p>' : ''}
    <div id="djenText"><p class="muted">Buscando o texto no DJEN…</p></div>
    <div class="form-grid"><label>Decisão<select name="decision"><option value="Vincular">Vincular ao processo</option><option value="Descartar">Arquivar sem vínculo</option></select></label><label>Processo<select name="processId"><option value="">Selecione</option>${processOptions(g.process?.id)}</select></label>
    ${g.process ? '' : '<p class="wide">Este processo ainda não está na Central. <button type="button" class="secondary" id="djenRegister">Cadastrar processo</button></p>'}
    <label class="wide" id="djenFoundLabel" hidden>Prazos encontrados no texto<select id="djenFound"></select></label><label>Prazo em dias úteis (opcional)<input name="days" type="number" min="1" max="180" step="1" placeholder="Leia na intimação"></label><label>Criar tarefa para<input name="dueDate" type="date"></label>
    <p class="wide" id="djenDeadline">${hint}</p><ul class="wide" id="djenNotes" hidden></ul>
    <label class="wide">Providência ou nota<textarea name="reviewNote"></textarea></label><p class="muted wide">A decisão fica na auditoria e não pode ser alterada.</p></div>`, async fd => {
    const { days, dueDate, decision, processId, reviewNote } = Object.fromEntries(fd), ids = fd.getAll('item');
    if (!ids.length) throw new Error('Marque ao menos uma publicação.');
    if (decision === 'Vincular' && !processId) throw new Error(g.process ? 'Selecione o processo.' : 'Cadastre o processo, escolha um já cadastrado ou mude a decisão para "Arquivar sem vínculo".');
    if (days && !dueDate) throw new Error('Informe a data da tarefa ou apague os dias.');
    if (dueDate && decision !== 'Vincular') throw new Error('Para criar a tarefa, vincule ao processo.');
    if (dueDate && dueDate < todayIso() && !confirm('A data da tarefa já passou. Registrar mesmo assim?')) throw new Error('Confira a data da tarefa.');
    // A tarefa vem primeiro: se a revisão falhar, repetir não duplica nem deixa o prazo sem tarefa.
    if (dueDate) await api('/api/tasks', { method: 'POST', headers: { 'Idempotency-Key': `djen-${ids[0]}-${dueDate}` }, body: JSON.stringify({ title: `Prazo: ${reviewNote || g.items.find(x => x.id === ids[0]).kind} · ${g.number || 'sem número'}`.slice(0, 220), processId, priority: 'Alta', dueDate }) });
    for (const id of ids.filter(x => !saved.has(x))) {
      try { await api(`/api/evidence/${id}/review`, { method: 'PATCH', body: JSON.stringify({ decision, processId, reviewNote }) }); saved.add(id); }
      catch (error) { throw Object.assign(new Error(`${error.message}${saved.size ? ` Já ficaram registradas ${saved.size} de ${ids.length}. Tente de novo para concluir.` : ''}`), { handled: error.handled }); }
    }
    toast(`${qty(ids.length, 'publicação revisada', 'publicações revisadas')}${dueDate ? ' e tarefa criada' : ''}.`); await renderDjen({ auto: false });
  }, 'Registrar decisão');

  const form = $('#modalForm'), field = name => form.querySelector(`[name=${name}]`), turn = $('#modalTitle');
  const picked = () => { const on = new Set([...form.querySelectorAll('[name=item]:checked')].map(x => x.value)); return g.items.filter(x => on.has(x.id)); };
  let deadlines = [], loaded = false, typed = false, computed = '', counted = '';
  const count = () => {
    const out = $('#djenDeadline'), days = Number(field('days').value), base = picked().find(x => !x.cancelled), due = field('dueDate');
    // Mesma conta, nada a refazer: a data que o advogado trocou à mão fica.
    if (days && counted === `${days}|${base?.availableOn}`) return;
    counted = `${days}|${base?.availableOn}`;
    if (due.value === computed) due.value = '';
    computed = '';
    if (!days) { out.textContent = hint; return; }
    if (!base) { out.textContent = 'Marque uma publicação que não esteja cancelada.'; return; }
    try {
      const r = prazoSuggest(base.availableOn, days, base.court || '');
      due.value = computed = r.end;
      out.innerHTML = `Publicação em ${date(r.published)}, contagem desde ${date(r.start)}. <strong>Limite seguro: ${date(r.end)}.</strong> ${r.end < todayIso() ? '<strong class="danger-text">Já passou: confira nos autos.</strong> ' : ''}${r.courtEnd ? `Com o calendário do ${esc(base.court)}: ${date(r.courtEnd)}, se as suspensões forem comprovadas.` : `Sem calendário do ${esc(base.court || 'tribunal')} para o período.`} Confirme nos autos. Não vale para prazo penal, em horas ou em dias corridos, nem para intimação feita por outro meio.`;
    } catch (error) { out.textContent = error.message; }
  };
  const read = () => {
    const chosen = picked(), texts = new Map();
    for (const x of chosen) { const text = state.djenTexts?.get(x.id)?.text; if (text) texts.set(text, [...(texts.get(text) || []), x]); }
    $('#djenText').innerHTML = [...texts].map(([text, xs], i) => `<details ${i ? '' : 'open'}><summary>Texto de ${date(xs[0].availableOn)}${xs.length > 1 ? `, igual em ${xs.length} publicações` : ''}</summary><div class="memory djen-text">${esc(text)}</div></details>`).join('') || `<p class="muted">${chosen.length ? 'O DJEN não devolveu este texto. Abra a certidão.' : 'Marque uma publicação para ler o texto.'}</p>`;
    const reads = [...texts.keys()].map(text => readPublication(text, true)), days = [...new Set(reads.map(r => r.days))], notes = [...new Set([...(g.criminal ? ['Vara criminal: o prazo corre em dias corridos. Não use a contagem daqui.'] : []), ...reads.flatMap(r => r.notes)])];
    deadlines = reads.flatMap(r => r.deadlines).filter((x, i, all) => all.findIndex(y => y.value === x.value && y.unit === x.unit && y.strong === x.strong) === i);
    const suggested = !g.criminal && days.length === 1 ? days[0] : null;
    $('#djenFoundLabel').hidden = !deadlines.length;
    $('#djenFound').innerHTML = `<option value="">Escolha ou digite os dias abaixo</option>${deadlines.map((x, i) => `<option value="${i}" ${suggested && x.strong && x.value === suggested ? 'selected' : ''}>${x.value} ${esc(x.unit)}: …${esc(x.excerpt)}…</option>`).join('')}`;
    $('#djenNotes').hidden = !notes.length; $('#djenNotes').innerHTML = notes.map(x => `<li>${esc(x)}</li>`).join('');
    if (!typed) field('days').value = suggested || '';
    count();
  };
  field('days').oninput = () => { typed = true; count(); };
  form.querySelectorAll('[name=item]').forEach(x => { x.onchange = () => { if (loaded) read(); else count(); }; });
  $('#djenFound').onchange = e => {
    const x = deadlines[e.target.value];
    if (!x) return;
    typed = true; field('days').value = x.unit === 'dias úteis' ? x.value : '';
    if (x.unit !== 'dias úteis') toast(`Prazo em ${x.unit}: preencha a data à mão.`);
    count();
  };
  if ($('#djenRegister')) $('#djenRegister').onclick = () => {
    const parties = g.items.flatMap(x => state.djenTexts?.get(x.id)?.parties || []), names = [...new Set(parties.map(p => p.name))], side = s => parties.find(p => p.side === s)?.name;
    openProcessForm({ ...(g.watched.length === 1 ? { clientId: g.watched[0] } : {}), number: g.number, area: g.labor ? 'Trabalhista' : 'Cível', title: ([side('A'), side('P')].filter(Boolean).join(' x ') || names[0] || `Processo ${g.number}`).slice(0, 160) }, { names, after: async () => { await renderDjen({ auto: false }); openDjenReview(key); } });
  };
  (async () => {
    try {
      state.djenTexts ||= new Map();
      if (!g.items.every(x => state.djenTexts.has(x.id))) for (const [id, text] of await djenTexts(g.items)) state.djenTexts.set(id, text);
      if ($('#modalTitle') === turn) { loaded = true; read(); }
    } catch (error) { if ($('#modalTitle') === turn) $('#djenText').innerHTML = `<p class="danger-text">Não consegui trazer o texto. ${esc(error.message)} Abra a certidão ou os autos.</p>`; }
  })();
}
