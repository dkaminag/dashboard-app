// Uso: railway run ... -- node disable-qa-user.mjs (depois de node build.mjs)
// Desativa somente a conta de teste CJ_QA_USER, encerra as sessões dela e registra na auditoria. Não apaga nada.
import crypto from 'node:crypto';

const username = String(process.env.CJ_QA_USER || '').trim().toLowerCase();
if (!/^qa_[a-z0-9_.-]{3,80}$/.test(username)) throw new Error('CJ_QA_USER não é uma conta de teste.');

await import('./.build/bind-runtime.mjs');
const { createStore } = await import('./.build/runtime/src/store-factory.mjs');
const { appendAuditEntry, loadAuditKeyring, verifyAuditChain } = await import('./.build/runtime/src/audit-integrity.mjs');
const { persistAuditDelta, readAuditState } = await import('./.build/runtime/src/postgres-audit.mjs');

const keyring = loadAuditKeyring();
const { pool } = await createStore();
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const { rows } = await client.query('SELECT user_id, payload FROM central_juridica_users WHERE username_normalized=$1 FOR UPDATE', [username]);
  if (rows.length !== 1) throw new Error(`Conta ${username} não encontrada.`);
  const { user_id: id, payload: user } = rows[0];
  if (user.role !== 'assistant') throw new Error(`Conta ${username} não tem o perfil esperado.`);

  if (user.active === false) {
    await client.query('ROLLBACK');
    console.log(`PASS conta ${username} já estava desativada.`);
  } else {
    const now = new Date().toISOString();
    await client.query('UPDATE central_juridica_users SET payload=$2::jsonb, updated_at=now() WHERE user_id=$1',
      [id, JSON.stringify({ ...user, active: false, updatedAt: now })]);
    const sessions = await client.query('DELETE FROM central_juridica_sessions WHERE user_id=$1', [id]);

    const audit = await readAuditState(client, { forUpdate: true });
    const before = structuredClone(audit);
    appendAuditEntry(audit, {
      id: `audit_${crypto.randomUUID()}`, action: 'QA_SYNTHETIC_USER_DISABLED', entity: 'user', entityId: id,
      requestId: `maintenance_${crypto.randomUUID()}`, actor: null,
      detail: { username, synthetic: true, sessionsRevoked: sessions.rowCount }, at: now
    }, keyring);
    await persistAuditDelta(client, before, audit, keyring);
    if (!verifyAuditChain(await readAuditState(client), keyring).ok) throw new Error('A trilha de auditoria não conferiu. Nada foi alterado.');
    await client.query('COMMIT');
    console.log(`PASS conta ${username} desativada, ${sessions.rowCount} sessões encerradas, auditoria íntegra.`);
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  client.release();
  await pool.end();
}
