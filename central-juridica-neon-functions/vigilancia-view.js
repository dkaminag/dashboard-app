// Empresas vigiadas: situação na tela Intimações e conferência semanal da certidão trabalhista. Anexado ao app.js por build.mjs.
const LABOR_URL = 'https://www.trt9.jus.br/certidao/';

function watchPanel(d) {
  const list = state.clients.filter(c => c.watch && c.status !== 'Inativo'), info = djenWatchInfo(d, state.djenWatchFailed), due = new Set(laborDue(state.clients, d.today).map(c => c.id));
  if (!list.length) return '';
  const line = c => { const w = d.watches.find(x => x.clientId === c.id); return `<div class="list-item toolbar"><div><strong>${esc(c.name)}</strong><small>DJEN pelo nome: ${w?.until ? `até ${date(w.until)}` : 'ainda não consultado'}</small>${c.type === 'Pessoa física' ? '' : `<small class="${due.has(c.id) ? 'danger-text' : ''}">Certidão trabalhista: ${c.laborCheckedAt ? `conferida em ${date(c.laborCheckedAt)}` : 'nunca conferida'}</small>`}</div>${canWrite() && c.type !== 'Pessoa física' ? `<button class="${due.has(c.id) ? 'primary' : 'secondary'} labor-check" data-id="${esc(c.id)}">Conferir certidão</button>` : ''}</div>`; };
  return `<details class="panel" id="watchPanel" ${due.size || !info?.ok ? 'open' : ''}><summary>Empresas vigiadas (${list.length})</summary>${info ? `<p class="${info.ok ? 'muted' : 'danger-text'}">${esc(info.text)}</p>` : ''}<div class="list">${list.map(line).join('')}</div><p class="muted">A primeira citação da empresa costuma ir para o Domicílio Judicial Eletrônico ou pelo correio, e não para o DJEN. A certidão é o que mostra a ação que ninguém avisou.</p></details>`;
}
function bindWatchPanel() { $$('.labor-check').forEach(b => { b.onclick = () => openLaborCheck(b.dataset.id); }); }

function openLaborCheck(id) {
  const c = state.clients.find(x => x.id === id), keyOf = onceKeys(); let result = null;
  openModal('Conferir ações trabalhistas', `<p><strong>${esc(c.legalName || c.name)}</strong>${c.cnpj ? `<br>${esc(c.cnpj)} <button type="button" class="action-link" id="laborCopy">Copiar CNPJ</button>` : '<br><span class="danger-text">Cliente sem CNPJ no cadastro.</span>'}</p>
    <ol><li><a href="${LABOR_URL}" target="_blank" rel="noopener noreferrer">Abra as certidões do TRT do Paraná</a> e escolha "Certidão de Feitos Trabalhistas da Justiça do Trabalho".</li><li>Pesquise pelo CNPJ e gere a certidão.</li><li>Copie o texto inteiro e cole aqui.</li></ol>
    <label>Texto da certidão<textarea id="laborText" rows="6"></textarea></label><p><button type="button" class="secondary" id="laborRead">Conferir</button></p><div id="laborOut" aria-live="polite"></div><p class="muted">Vale só para o Paraná. Se a empresa atua em outro estado, confira também o tribunal de lá.</p>`, async () => {
    if (!result) throw new Error('Cole a certidão e clique em Conferir.');
    if (!result.confirmed && !$('#laborSure').checked) throw new Error('Confirme que a certidão é desta empresa.');
    await refreshCore();
    // Cada ação sem cadastro vira tarefa de hoje: fica à vista mesmo se ninguém cadastrar agora.
    const today = todayIso(), jobs = [...result.missing, ...result.wrong].filter(n => !state.tasks.some(t => t.status !== 'Concluída' && t.title.includes(n)));
    for (const n of jobs) await postOnce('/api/tasks', { title: `${result.wrong.includes(n) ? 'Conferir número na certidão trabalhista' : 'Ação trabalhista sem cadastro'}: ${n} (${c.name})`.slice(0, 220), priority: 'Crítica', dueDate: today }, keyOf);
    await api(`/api/clients/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ laborCheckedAt: today }) });
    toast(result.missing.length + result.wrong.length ? `${qty(result.missing.length + result.wrong.length, 'número para conferir', 'números para conferir')}. Veja as tarefas de hoje.` : 'Certidão conferida. Nada novo.'); await refreshView();
  }, 'Registrar conferência');
  if ($('#laborCopy')) $('#laborCopy').onclick = act(async b => { await navigator.clipboard.writeText(c.cnpj); b.textContent = 'Copiado'; });
  $('#laborText').oninput = () => { result = null; $('#laborOut').innerHTML = ''; };
  $('#laborRead').onclick = () => {
    result = null; $('#modalError').textContent = '';
    try { result = readCertificate($('#laborText').value, c, state.processes); } catch (error) { $('#laborOut').innerHTML = `<p class="danger-text">${esc(error.message)}</p>`; return; }
    const r = result, list = (title, items) => items.length ? `<h4>${title} (${items.length})</h4><ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    $('#laborOut').innerHTML = `${r.none ? '<p><strong>Nenhuma ação na certidão.</strong></p>' : ''}${r.missing.length ? '<p class="danger-text"><strong>Há ação que não está na Central.</strong> Ao registrar, cada uma vira tarefa crítica para hoje.</p>' : ''}${list('Não cadastradas', r.missing)}${list('Já cadastradas', r.known.map(p => p.title))}${list('Número com dígito errado, confira na certidão', r.wrong)}${r.confirmed ? '' : '<label class="check-line"><input type="checkbox" id="laborSure"> O texto não traz o CNPJ nem o nome da empresa. Confirmo que a certidão é dela</label>'}`;
  };
}
