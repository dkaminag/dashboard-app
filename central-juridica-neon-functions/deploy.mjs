// Uso: railway run -p PROJETO -e production -s central-juridica-v3-2-prod -- node deploy.mjs [--check]
// Recebe do Railway as variáveis já resolvidas, sem arquivo, publica dist/ no Neon e confere o serviço.
// Imprime só nomes de variáveis, nunca valores.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = 'little-butterfly-23082309';
const BRANCH = 'br-misty-darkness-aydj2mqf';
const SLUG = 'centraljuridica';

const EXACT = { CJ_ENV: 'production', CJ_SECURE_COOKIE: 'true', CJ_PG_SSL: 'true', CJ_DOCUMENT_STORAGE_MODE: 'postgres', CJ_INTAKE_ENABLED: 'true' };
const REQUIRED = ['CJ_DATABASE_URL', 'CJ_RUNTIME_DB_PASSWORD', 'CJ_INTAKE_TOKEN', 'CJ_IDEMPOTENCY_KEY'];
const KEYRINGS = ['CJ_AUDIT', 'CJ_MFA', 'CJ_DOCUMENT', 'CJ_BACKUP'];
// Proxy e recuperação são do container; contas QA e admin já existem no banco; marcadores de deploy ninguém lê.
const SKIP = /^CJ_(BEHIND_PROXY|TRUST_PROXY|DR_|QA_|ADMIN_|PREVIEW_|SCHEMA_PREPARED|REF_|RELEASE_COMMIT)|_REV$/;

function selectVariables(all) {
  const vars = Object.fromEntries(Object.entries(all).filter(([name, value]) => name.startsWith('CJ_') && !SKIP.test(name) && value !== ''));
  // Segundo a Neon, o primeiro IP deste cabeçalho é o do visitante. Sem ele, todos dividem um só limite de login.
  vars.CJ_CLIENT_IP_HEADER = 'x-forwarded-for';
  const problems = [];
  for (const [name, value] of Object.entries(vars)) {
    if (value.includes('${{')) problems.push(`${name}: é uma referência do Railway; não foi resolvida`);
    if (name.endsWith('_KEYRING')) {
      try { JSON.parse(value); } catch { problems.push(`${name}: JSON inválido`); }
    }
  }
  for (const [name, value] of Object.entries(EXACT)) if (vars[name] !== value) problems.push(`${name}: esperado ${value}`);
  for (const name of REQUIRED) if (!vars[name]) problems.push(`${name}: ausente`);
  for (const name of KEYRINGS) if (!vars[`${name}_KEYRING`] && !vars[`${name}_KEY`]) problems.push(`${name}_KEY ou ${name}_KEYRING: ausente`);
  return { vars, problems };
}

async function verify(base) {
  const get = async (route, options) => (await fetch(base + route, { ...options, signal: AbortSignal.timeout(30000) })).status;
  const checks = [
    ['tela inicial', await get('/'), 200],
    ['visual e letra da página', Math.max(await get('/styles.css'), await get('/fonte.woff2')), 200],
    ['/api/health', await get('/api/health'), 200],
    ['/api/ready', await get('/api/ready'), 200],
    ['painel sem login', await get('/api/dashboard'), 401],
    ['contato sem credencial', await get('/api/intake/leads', { method: 'POST', body: '{}' }), 401]
  ];
  for (const [name, status, expected] of checks) console.log(`${status === expected ? 'PASS' : 'FAIL'} ${name}: ${status}`);
  return checks.every(([, status, expected]) => status === expected);
}

function neon(args, options) {
  const result = spawnSync('npx', ['--yes', 'neon@latest', ...args], { encoding: 'utf8', ...options });
  // Não repassa o erro original: ele poderia conter a linha de comando com os valores.
  if (result.error || result.status !== 0) throw new Error(`"neon ${args.slice(0, 2).join(' ')}" falhou (código ${result.status ?? result.error?.code}).`);
  return result.stdout;
}

async function main([flag]) {
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error(`Node ${process.versions.node} é antigo. Use o Node 24, o mesmo do Neon Functions.`);
  if (!process.env.CJ_DATABASE_URL) throw new Error('As variáveis do Railway não chegaram. Execute por "railway run", como no README.');
  const { vars, problems } = selectVariables(process.env);
  console.log(`Variáveis que vão para o Neon: ${Object.keys(vars).sort().join(', ')}`);
  if (problems.length) throw new Error(`Nada foi publicado. Corrija:\n- ${problems.join('\n- ')}`);
  if (flag === '--check') return console.log('PASS conferência das variáveis. Nada foi publicado.');

  await fs.access(path.join(here, 'dist/index.mjs')).catch(() => { throw new Error('Execute antes: node build.mjs'); });
  const target = ['--project-id', PROJECT, '--branch', BRANCH];
  neon(['functions', 'deploy', SLUG, '--src', path.join(here, 'dist'), '--no-bundle', '--wait', ...target,
    ...Object.entries(vars).flatMap(([name, value]) => ['--env', `${name}=${value}`])], { stdio: 'inherit' });

  const info = neon(['functions', 'get', SLUG, ...target, '--output', 'json'], { stdio: ['inherit', 'pipe', 'inherit'] });
  const base = /"invocation_url"\s*:\s*"([^"]+)"/.exec(info)?.[1]?.replace(/\/+$/, '');
  if (!base) throw new Error('Publicado, mas o Neon não devolveu o endereço. Rode "npx neon functions get centraljuridica".');
  console.log(`Endereço da Central: ${base}`);
  if (!await verify(base)) throw new Error('Publicado, mas a conferência falhou. Não troque o endereço no Cloudflare.');
  console.log(`\nPASS. No Cloudflare Pages, defina CJ_INTAKE_BASE_URL = ${base}`);
}

main(process.argv.slice(2)).catch(error => { console.error(`FAIL ${error.message}`); process.exit(1); });
