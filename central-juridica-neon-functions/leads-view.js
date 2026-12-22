// Tela "Contatos do site": lista, sem alterar, os contatos recebidos pelo formulário. Anexada ao app.js por build.mjs.
async function renderLeads(){
  const { leads } = await api('/api/leads');
  const rows = leads.map(l => `<tr><td>${esc(new Date(l.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}</td><td><strong>${esc(l.name)}</strong><br><small>${esc(l.organization || l.profileType)}</small></td><td>${esc(l.phone || '—')}<br><small>${esc(l.email)}</small></td><td>${esc(l.area)}</td><td>${l.deadlineDate ? date(l.deadlineDate) : '—'}</td><td><span class="badge">${esc(l.status)}</span></td></tr>`).join('');
  content.innerHTML = `<div class="toolbar"><p class="muted">${leads.length} contatos, do mais recente ao mais antigo.</p></div><div class="panel">${leads.length ? `<div class="table-wrap"><table><thead><tr><th>Recebido em</th><th>Nome</th><th>Contato</th><th>Área</th><th>Prazo</th><th>Situação</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty">Nenhum contato recebido.</div>'}</div>`;
}
