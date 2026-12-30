// Aceite sintético: prepara dois bancos vazios, sobe dist/ e roda o smoke certificado da v3.2.
// Uso: E2E_PG_URL=postgres://admin:senha@127.0.0.1:5432/postgres node e2e-local.mjs
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const pgUrl = new URL(process.env.E2E_PG_URL || '');
if (!['127.0.0.1', 'localhost'].includes(pgUrl.hostname)) throw new Error('E2E aceita somente PostgreSQL local.');

const key = () => crypto.randomBytes(32).toString('base64url');
const password = () => `Aa1!${crypto.randomBytes(18).toString('base64url')}`;
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  CJ_ENV: 'production',
  CJ_SECURE_COOKIE: 'true',
  CJ_DOCUMENT_STORAGE_MODE: 'postgres',
  CJ_DATABASE_URL: pgUrl.href,
  CJ_DR_DATABASE_URL: pgUrl.href,
  CJ_RUNTIME_DB_PASSWORD: crypto.randomBytes(32).toString('base64url'),
  CJ_AUDIT_KEY: key(),
  CJ_MFA_KEY: key(),
  CJ_DOCUMENT_KEY: key(),
  CJ_BACKUP_KEY: key(),
  CJ_IDEMPOTENCY_KEY: key(),
  CJ_INTAKE_ENABLED: 'true',
  CJ_INTAKE_TOKEN: key(),
  CJ_ADMIN_USER: 'admin_e2e',
  CJ_ADMIN_PASSWORD: password(),
  CJ_QA_USER: 'qa_e2e',
  CJ_QA_PASSWORD: password()
};

function run(script, cwd, extra = {}) {
  return new Promise((resolve, reject) => {
    spawn(process.execPath, [script], { cwd, env: { ...env, ...extra }, stdio: 'inherit' })
      .once('error', reject)
      .once('exit', code => code === 0 ? resolve() : reject(new Error(`${path.basename(script)} saiu com ${code}`)));
  });
}

const work = path.join(here, '.build');
const prepare = 'prepare-central-juridica-v32-isolated.mjs';
await fs.copyFile(path.join(repo, 'dashboard-backend', prepare), path.join(work, prepare));
// Banco vazio: o runtime cria o admin no primeiro boot; a conta QA vem depois.
await run(path.join(work, prepare), work, { CJ_ADMIN_FIRST_BOOTSTRAP: 'true' });

Object.assign(process.env, env);
const { default: fn } = await import('./dist/index.mjs');
await run(path.join(work, 'sync-qa-user.mjs'), work, { CJ_DATABASE_URL: process.env.CJ_DATABASE_URL });

// Faz o papel da plataforma: HTTP de entrada para Request, Response para HTTP.
const server = http.createServer(async (req, res) => {
  try {
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    const response = await fn.fetch(new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method, headers: req.headers, body: hasBody ? req : undefined, duplex: 'half'
    }));
    res.writeHead(response.status, [...response.headers].flat());
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
});
await new Promise(resolve => server.listen(Number(process.env.E2E_PORT || 0), '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

await run(path.join(repo, 'central-juridica-v32-verifier/smoke.mjs'), here, { CJ_PREVIEW_BASE_URL: base });
await run(path.join(here, 'diagnose.mjs'), here, { DIAGNOSE_BASE_URL: base });
const { djenE2e } = await import('./e2e-djen.mjs');
const djen = await djenE2e({ base, env });
const { atendimentoE2e } = await import('./e2e-atendimento.mjs');
await atendimentoE2e({ base, cookie: djen.cookie });
const { usoE2e } = await import('./e2e-uso.mjs');
await usoE2e({ base, cookie: djen.cookie });
const { datasE2e } = await import("./datas-e2e.mjs");
await datasE2e({ base, cookie: djen.cookie, intakeToken: env.CJ_INTAKE_TOKEN });
const qaLogin = async () => (await fetch(`${base}/api/login`, {
  method: 'POST', headers: { 'content-type': 'application/json', origin: base },
  body: JSON.stringify({ username: env.CJ_QA_USER, password: env.CJ_QA_PASSWORD })
})).status;
if (await qaLogin() !== 200) throw new Error('A conta QA deveria entrar antes de ser desativada.');
await run(path.join(here, 'disable-qa-user.mjs'), here);
await run(path.join(here, 'disable-qa-user.mjs'), here);
if (await qaLogin() !== 401) throw new Error('A conta QA ainda entra depois de desativada.');
await run(path.join(here, 'backup.mjs'), here);
await run(path.join(here, 'backup.mjs'), here);
const { default: pg } = await import('./.build/runtime/node_modules/pg/lib/index.js');
const copy = new pg.Client({ connectionString: Object.assign(new URL(pgUrl), { pathname: '/central_juridica_v32_dr_r3' }).href });
await copy.connect();
await copy.query("INSERT INTO central_juridica_leads(lead_id,status,source,payload,created_at,updated_at) VALUES('lead_so_na_copia','Novo','site','{}',now(),now())");
const refused = await run(path.join(here, 'backup.mjs'), here).then(() => false, () => true);
const kept = (await copy.query("SELECT 1 FROM central_juridica_leads WHERE lead_id='lead_so_na_copia'")).rowCount === 1;
await copy.end();
if (!refused || !kept) throw new Error('O backup deveria parar quando a cópia tem um registro que falta no principal.');
console.log(JSON.stringify({ event: 'NEON_FUNCTION_LOCAL_E2E', passed: true, node: process.version }));
if (process.env.E2E_KEEP === 'true') console.log(JSON.stringify({ event: 'E2E_KEPT', base, cookie: djen.cookie }));
else process.exit(0);
