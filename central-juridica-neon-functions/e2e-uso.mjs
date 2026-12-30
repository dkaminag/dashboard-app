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
  assert.equal((await call('GET', '/api/audit/integrity')).status, 200);
  console.log(JSON.stringify({ event: 'USO_E2E', passed: true }));
}
