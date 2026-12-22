// Uso: railway run ... -- node diagnose.mjs (depois de node build.mjs)
// Só leitura: não grava contato, não muda senha e não mostra segredos nem dados de clientes.
const base = process.env.DIAGNOSE_BASE_URL || 'https://br-misty-darkness-aydj2mqf-centraljuridica.compute.c-5.us-east-2.aws.neon.tech';
if (!process.env.CJ_DATABASE_URL) throw new Error('Execute por "railway run", como no README.');

await import('./.build/bind-runtime.mjs');
const { createStore } = await import('./.build/runtime/src/store-factory.mjs');
const { verifyPassword } = await import('./.build/runtime/src/auth.mjs');

// Corpo vazio: com a credencial certa a Central responde 400 (nome obrigatório) e nada é registrado.
const intake = await fetch(`${base}/api/intake/leads`, {
  method: 'POST',
  headers: { authorization: `Bearer ${process.env.CJ_INTAKE_TOKEN}`, 'content-type': 'application/json', 'idempotency-key': `diagnose-${Date.now()}` },
  body: '{}',
  signal: AbortSignal.timeout(30000)
});
console.log(`${intake.status === 400 ? 'PASS' : 'FAIL'} Central aceita a credencial de contato do Railway: ${intake.status}`);

const { pool } = await createStore();
try {
  const count = async table => (await pool.query(`SELECT count(*)::int AS n FROM central_juridica_${table}`)).rows[0].n;
  console.log(`Registros: ${await count('clients')} clientes, ${await count('processes')} processos, ${await count('leads')} contatos`);
  const last = await pool.query("SELECT max(created_at) AS at FROM central_juridica_leads WHERE payload->>'landingPage' LIKE '/contato%'");
  console.log(`Último contato vindo do formulário: ${last.rows[0].at?.toISOString() ?? 'nenhum'}`);

  const adminUser = String(process.env.CJ_ADMIN_USER || '').trim().toLowerCase();
  const { rows } = await pool.query('SELECT payload FROM central_juridica_users ORDER BY username_normalized');
  for (const { payload: user } of rows) {
    const mfa = user.mfa?.enabled ? `autenticador ativo, ${user.mfa.recoveryCodesRemaining ?? 0} códigos de recuperação` : 'sem autenticador';
    console.log(`Usuário ${user.username}: ${user.role}, ${user.active === false ? 'inativo' : 'ativo'}, ${mfa}`);
    if (user.username.toLowerCase() === adminUser) {
      const matches = await verifyPassword(process.env.CJ_ADMIN_PASSWORD, user.passwordHash);
      console.log(`${matches ? 'PASS' : 'FAIL'} senha guardada no Railway (CJ_ADMIN_PASSWORD) abre a conta ${user.username}`);
    }
  }
} finally {
  await pool.end();
}
