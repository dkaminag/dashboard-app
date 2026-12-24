// Aceite sintético da pasta do cliente e dos índices pela API da Central. Chamado por e2e-local.mjs.
import assert from 'node:assert/strict';

export async function atendimentoE2e({ base, cookie }) {
  const call = async (method, route, body, headers = { cookie }) => {
    const res = await fetch(base + route, { method, headers: { 'content-type': 'application/json', origin: base, ...headers }, body: body && JSON.stringify(body) });
    return { status: res.status, res };
  };
  assert.equal((await call('GET', '/api/indices', null, {})).status, 401);
  const indices = await call('GET', '/api/indices');
  const data = await indices.res.json();
  // Sem acesso ao Banco Central o resultado correto é recusar, nunca estimar.
  if (indices.status === 200) assert.equal(data.taxaLegal['2024-08'], 0.605306);
  else assert.ok(indices.status === 503 && data.error.includes('Banco Central'));

  const processId = (await (await call('GET', '/api/processes')).res.json()).processes[0].id;
  const list = 'Lista salva em teste\nCTPS\nHolerites';
  const saved = await call('POST', '/api/documents', { name: 'Lista de documentos do caso.txt', processId, mimeType: 'text/plain', contentBase64: Buffer.from(list).toString('base64') }, { cookie, 'idempotency-key': 'lista-teste' });
  assert.equal(saved.status, 201);
  const { document } = await saved.res.json();
  assert.equal(document.encrypted, true);
  const { documents } = await (await call('GET', `/api/documents?processId=${processId}`)).res.json();
  assert.ok(documents.some(d => d.id === document.id && d.createdAt));
  assert.equal(await (await call('GET', `/api/documents/${document.id}/content`)).res.text(), list);
  console.log(JSON.stringify({ event: 'ATENDIMENTO_E2E', passed: true, bancoCentral: indices.status === 200 ? 'consultado' : 'sem acesso daqui, recusa verificada' }));
}
