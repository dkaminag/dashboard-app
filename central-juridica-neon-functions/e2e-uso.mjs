// Aceite sintético de editar cliente, auditar processo e datas inválidas pela API. Chamado por e2e-local.mjs.
import assert from 'node:assert/strict';

export async function usoE2e({ base, cookie }) {
  const call = async (method, route, body, c = cookie) => { const res = await fetch(base + route, { method, headers: { 'content-type': 'application/json', origin: base, cookie: c }, body: body && JSON.stringify(body) }); return { status: res.status, body: await res.json().catch(() => ({})) }; };
  const { clients: [client] } = (await call('GET', '/api/clients')).body, route = `/api/clients/${client.id}`;
  assert.equal((await call('PATCH', route, { phone: '1' }, '')).status, 401);
  assert.equal((await call('PATCH', '/api/clients/nao_existe', { phone: '1' })).status, 404);
  assert.equal((await call('PATCH', route, { name: 'x' })).status, 400);
  const saved = await call('PATCH', route, { phone: '45900000000', id: 'trocado' });
  assert.deepEqual([saved.status, saved.body.client.phone, saved.body.client.id], [200, '45900000000', client.id]);
  assert.equal((await call('GET', '/api/clients')).body.clients.find(c => c.id === client.id).phone, '45900000000');
  const { processes: [record] } = (await call('GET', '/api/processes')).body;
  const audit = await call('POST', `/api/processes/${record.id}/audit`);
  assert.deepEqual([audit.status, typeof audit.body.audit.score], [200, 'number']);
  assert.equal((await call('POST', '/api/tasks', { title: 'Data inválida', dueDate: '2026-02-30' })).status, 400);
  assert.equal((await call('GET', '/api/processes/nao_existe/andamentos')).status, 404);
  const family = await call('POST', '/api/processes', { title: 'Inventário fictício', clientId: client.id, area: 'Família e sucessões' });
  assert.deepEqual([family.status, family.body.process.area], [201, 'Família e sucessões']);
  // PDF, imagem e texto abrem na tela só quando pedido; os outros tipos sempre baixam.
  const upload = async (name, mimeType, content) => (await call('POST', '/api/documents', { name, mimeType, processId: record.id, contentBase64: Buffer.from(content).toString('base64') })).body.document.id;
  const shown = async (id, query = '') => { const res = await fetch(`${base}/api/documents/${id}/content${query}`, { headers: { cookie } }); return [res.headers.get('content-disposition').split(';')[0], res.headers.get('cache-control')]; };
  const text = await upload('nota-ficticia.txt', 'text/plain', 'ação'), word = await upload('ata-ficticia.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'PK\u0003\u0004x');
  assert.deepEqual([await shown(text, '?ver=1'), await shown(text), await shown(word, '?ver=1')], [['inline', 'no-store'], ['attachment', 'no-store'], ['attachment', 'no-store']]);
  // Tela: o navegador só baixa de novo o que mudou, e a política de segurança continua em todas as respostas.
  for (const [route, type] of [['/', 'text/html'], ['/app.js', 'text/javascript'], ['/styles.css', 'text/css'], ['/fonte.woff2', 'font/woff2'], ['/marca.svg', 'image/svg'], ['/logo.svg', 'image/svg'], ['/logo.png', 'image/png'], ['/app.webmanifest', 'application/manifest+json'], ['/sw.js', 'text/javascript'], ['/icone-192.png', 'image/png'], ['/icone-512.png', 'image/png'], ['/icone-cheio-512.png', 'image/png'], ['/icone-apple.png', 'image/png']]) {
    const first = await fetch(base + route), again = await fetch(base + route, { headers: { 'if-none-match': `W/${first.headers.get('etag')}` } });
    assert.ok(first.headers.get('content-type').startsWith(type) && !first.headers.get('cache-control').includes('no-store'), route);
    assert.deepEqual([first.status, again.status, (await again.text()).length, again.headers.get('content-security-policy')], [200, 304, 0, first.headers.get('content-security-policy')], route);
  }
  const page = await (await fetch(base)).text();
  assert.ok(['dashboard', 'djen', 'calendar', 'processes', 'users'].every(v => page.includes(`data-view="${v}"`)) && !/ style=|<script>/.test(page));
  assert.equal((await call('GET', '/api/audit/integrity')).status, 200);
  console.log(JSON.stringify({ event: 'USO_E2E', passed: true }));
}
