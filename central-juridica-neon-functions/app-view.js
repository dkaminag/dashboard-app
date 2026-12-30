// Central como aplicativo na tela inicial do celular. Anexado ao app.js por build.mjs.
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installPrompt = null;
const showInstall = () => { $('#installApp').hidden = standalone() || !(installPrompt || matchMedia('(pointer:coarse)').matches); };
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; showInstall(); });
addEventListener('appinstalled', () => { installPrompt = null; $('#installApp').hidden = true; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { /* sem ele a Central funciona igual */ });
showInstall();

function openInstall() {
  if ($('.sidebar').classList.contains('open')) menu(false);
  openModal('Instalar no celular', `<p>A Central ganha um ícone na tela inicial e abre em tela cheia. O usuário e a senha são os mesmos.</p>
    ${standalone() ? '<p><strong>Você já está usando o aplicativo.</strong></p>' : installPrompt ? '<p><button type="button" class="primary" id="installNow">Instalar agora</button></p>' : ''}
    <h4>iPhone</h4><ol><li>Abra este endereço no Safari.</li><li>Toque em Compartilhar.</li><li>Escolha "Adicionar à Tela de Início" e confirme.</li></ol>
    <h4>Android</h4><ol><li>Abra este endereço no Chrome.</li><li>Toque no menu de três pontos.</li><li>Escolha "Instalar app" ou "Adicionar à tela inicial".</li></ol>
    <p><button type="button" class="secondary" id="installCopy">Copiar o endereço</button></p><p class="muted">Precisa de internet. Nenhum dado do escritório fica guardado no aparelho para uso sem conexão. Bloqueie o celular com senha.</p>`, null, null, false);
  if ($('#installNow')) $('#installNow').onclick = act(async () => { const p = installPrompt; installPrompt = null; await p.prompt(); modal.close(); showInstall(); });
  $('#installCopy').onclick = act(async b => { await navigator.clipboard.writeText(location.origin); b.textContent = 'Copiado'; });
}
$('#installApp').onclick = openInstall;
