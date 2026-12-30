// Aceite sintético das intimações do DJEN pela API da Central, com PostgreSQL local. Chamado por e2e-local.mjs.
import assert from 'node:assert/strict';
import { totpCode } from './.build/runtime/src/mfa.mjs';
import { addDays, localDay } from './.build/runtime/src/djen.mjs';

export async function djenE2e({ base, env }) {
  const call = async (method, route, { cookie = '', body, headers = {} } = {}) => {
    const res = await fetch(base + route, { method, headers: { 'content-type': 'application/json', origin: base, cookie, ...headers }, body: body && JSON.stringify(body) });
    return { status: res.status, cookie: (res.headers.get('set-cookie') || '').split(';')[0], body: await res.json().catch(() => ({})) };
  };
  const login = async (username, password, extra = {}) => {
    const r = await call('POST', '/api/login', { body: { username, password, ...extra } });
    assert.equal(r.status, 200, `login ${username}`);
    return r.cookie;
  };
  const today = localDay(new Date(), 'America/Sao_Paulo');
  const item = (id, extra = {}) => ({ id, hash: `hash${id}`, number: '0000001-20.2099.8.16.0000', court: 'TJPR', organ: 'Vara Fictícia', kind: 'Intimação', document: 'Despacho', date: today, ...extra });

  assert.equal((await call('GET', '/api/djen')).status, 401);
  const assistant = await login(env.CJ_QA_USER, env.CJ_QA_PASSWORD);
  assert.equal((await call('PUT', '/api/djen/oabs', { cookie: assistant, body: { oabs: ['PR 99999'] } })).status, 403);

  let admin = await login(env.CJ_ADMIN_USER, env.CJ_ADMIN_PASSWORD);
  assert.equal((await call('GET', '/api/djen', { cookie: admin })).status, 403, 'sem MFA o administrador não lê intimações');
  const setup = await call('POST', '/api/users/me/mfa/setup', { cookie: admin, body: { currentPassword: env.CJ_ADMIN_PASSWORD } });
  assert.equal((await call('POST', '/api/users/me/mfa/enable', { cookie: admin, body: { code: totpCode(setup.body.secret) } })).status, 200);
  admin = await login(env.CJ_ADMIN_USER, env.CJ_ADMIN_PASSWORD, { mfaCode: totpCode(setup.body.secret) });

  const client = await call('POST', '/api/clients', { cookie: admin, body: { name: 'Cliente Fictício' } });
  const proc = await call('POST', '/api/processes', { cookie: admin, body: { title: 'Processo fictício', number: '00000012020998160000', clientId: (client.body.client || client.body).id } });
  assert.equal(proc.status, 201);

  assert.equal((await call('PUT', '/api/djen/oabs', { cookie: admin, body: { oabs: ['XX 1'] } })).status, 400);
  const saved = await call('PUT', '/api/djen/oabs', { cookie: admin, body: { oabs: ['99.999/PR'] } });
  assert.deepEqual([saved.status, saved.body.oabs[0].oab, saved.body.oabs[0].from], [200, 'PR99999', addDays(today, -29)]);

  const send = (body, cookie = admin) => call('POST', '/api/djen/import', { cookie, body: { oab: 'PR99999', from: addDays(today, -29), to: today, items: [], ...body } });
  assert.equal((await send({ from: addDays(today, -5) })).status, 409, 'buraco no período é recusado');
  assert.equal((await send({ oab: 'PR88888' })).status, 409, 'OAB não cadastrada é recusada');
  assert.equal((await send({ items: [item(1), item(2, { date: addDays(today, -40) })] })).status, 400);
  assert.equal((await call('GET', '/api/djen', { cookie: admin })).body.pending, 0, 'lote recusado não grava nada');

  const first = await send({ items: [item(1), item(1), item(2, { number: '00000025020998160000', kind: '<img src=x onerror=alert(1)>', cancelled: true, texto: 'NAO GRAVAR' })] });
  assert.deepEqual([first.status, first.body.created], [200, 2]);
  const again = await send({ from: addDays(today, -3), items: [item(1), item(3)] }, assistant);
  assert.deepEqual([again.status, again.body.created], [200, 1], 'repetida não duplica');

  const status = (await call('GET', '/api/djen', { cookie: admin })).body;
  assert.deepEqual([status.pending, status.oabs[0].checkedToday, status.oabs[0].from], [3, true, addDays(today, -3)]);
  assert.ok(!JSON.stringify(status).includes('NAO GRAVAR'));
  const older = await send({ from: addDays(today, -3), items: [item(4, { date: addDays(today, -2), number: '00000040520998160000' })] });
  assert.deepEqual([older.status, older.body.created], [200, 1]);
  const queue = (await call('GET', '/api/djen', { cookie: admin })).body.items.filter(i => i.status === 'Pendente').map(i => i.availableOn);
  assert.deepEqual(queue, [addDays(today, -2), today, today, today], 'a pendente mais antiga vem primeiro');
  const linked = status.items.find(i => i.proposedProcessId);
  assert.equal(linked.number, '0000001-20.2099.8.16.0000');
  assert.equal((await call('PATCH', `/api/evidence/${linked.id}/review`, { cookie: admin, body: { decision: 'Vincular', processId: linked.proposedProcessId } })).status, 200);
  assert.equal((await call('GET', '/api/djen', { cookie: admin })).body.pending, 3);
  const after = (await call('GET', '/api/djen', { cookie: admin })).body.items;
  assert.deepEqual([after.length, after.at(-1).status], [4, 'Vinculado'], 'a revisada continua na lista, no fim');
  // Empresa vigiada: período próprio, sem aparecer entre as OABs nem ser desligada por elas.
  const make = body => call('POST', '/api/clients', { cookie: admin, body: { name: 'Fictícia', legalName: 'Fictícia Comércio Ltda', cnpj: '11222333000181', watch: true, ...body } });
  assert.equal((await make({ cnpj: '11222333000182' })).status, 400);
  const company = (await make()).body.client;
  assert.deepEqual([company.cnpj, company.watch], ['11.222.333/0001-81', true]);
  const bySend = body => call('POST', '/api/djen/import', { cookie: admin, body: { watch: company.id, from: addDays(today, -29), to: today, items: [item(1), item(9, { number: '00000090520998160000' })], ...body } });
  assert.equal((await bySend({ watch: 'cli_x' })).status, 409);
  assert.equal((await bySend({ from: addDays(today, -3) })).status, 409, 'buraco no período é recusado');
  assert.equal((await bySend()).body.created, 1, 'a que veio pela OAB não duplica');
  await call('PUT', '/api/djen/oabs', { cookie: admin, body: { oabs: ['PR99999'] } });
  const watched = (await call('GET', '/api/djen', { cookie: admin })).body;
  assert.deepEqual([watched.oabs.length, watched.watches.length, watched.watches[0].checkedToday, watched.items.filter(i => i.watchClientId === company.id).length], [1, 1, true, 1]);
  assert.ok(!JSON.stringify(watched).includes('NOME:'));
  const patch = body => call('PATCH', `/api/clients/${company.id}`, { cookie: admin, body });
  assert.deepEqual([(await patch({ laborCheckedAt: today })).body.client.watch, (await patch({ phone: '45' })).body.client.laborCheckedAt], [true, today], 'editar um campo preserva os outros');
  assert.equal((await patch({ legalName: 'Outra Razão Ltda' })).status, 200);
  assert.equal((await call('GET', '/api/djen', { cookie: admin })).body.watches[0].until, null, 'nome novo recomeça');
  await patch({ watch: false });
  assert.equal((await call('GET', '/api/djen', { cookie: admin })).body.watches.length, 0);
  assert.equal((await call('GET', '/api/audit/integrity', { cookie: admin })).body.ok, true);
  const actions = (await call('GET', '/api/audit-log', { cookie: admin })).body.auditLog.map(a => a.action);
  assert.equal(actions.filter(a => a === 'DJEN_PERIOD_IMPORTED').length, 4);
  console.log(JSON.stringify({ event: 'DJEN_E2E', passed: true }));
  return { cookie: admin };
}
