import assert from 'node:assert/strict';

export async function datasE2e({ base, cookie, intakeToken }) {
  const response = await fetch(base + '/api/processes', { headers: { cookie } });
  const { id: processId, clientId } = (await response.json()).processes[0];
  assert.ok(processId && clientId);
  const bad = '2027-02-31';
  const cases = [
    ['tasks', { title: 'Prazo QA', processId, dueDate: bad }],
    ['processes', { title: 'Data QA', clientId, nextDeadline: bad }],
    ['finance', { clientId, amount: 100, direction: 'Receita', category: 'Honorários fixos', dueDate: bad }],
    ['agreements', { processId, amount: 10, occurredAt: bad }],
    ['executions', { processId, measure: 'Penhora', reviewDate: bad }],
    ['preventive', { clientId, title: 'Data QA', referenceDate: bad }],
    ['intake/leads', { profileType: 'Empresa', name: 'Contato fictício', email: 'qa@example.invalid',
      area: 'Outro', source: 'site', deadlineDate: bad, urgency: 'Prazo informado' }]
  ];
  for (const [route, body] of cases) {
    const auth = route === 'intake/leads'
      ? { authorization: 'Bearer ' + intakeToken, 'idempotency-key': 'qa-data-20270231' }
      : { cookie, origin: base };
    const res = await fetch(base + '/api/' + route, {
      method: 'POST', headers: { 'content-type': 'application/json', ...auth },
      body: JSON.stringify(body)
    });
    assert.equal(res.status, 400, route);
    assert.match((await res.json()).error, /data|prazo|vencimento/i, route);
  }
  console.log(JSON.stringify({ event: 'DATAS_E2E', passed: true, routes: cases.length }));
}
