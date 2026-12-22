// Uso: node deploy.mjs caminho/central.env [--check]
// Lê as variáveis copiadas do Railway (.env ou JSON), publica dist/ no Neon e confere o serviço.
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
// Proxy e recuperação são do container; contas QA e admin já existem no banco.
const SKIP = /^CJ_(BEHIND_PROXY|TRUST_PROXY|DR_|QA_|ADMIN_|PREVIEW_|SCHEMA_PREPARED)/;

export function parseVariables(text) {
  if (text.trimStart().startsWith('{')) return JSON.parse(text);
  const vars = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    let value = match[2];
    if (/^'.*'$/.test(value)) value = value.slice(1, -1);
    else if (/^".*"$/.test(value)) value = value.slice(1, -1).replace(/\\(["\\])/g, '$1');
    vars[match[1]] = value;
  }
  return vars;
}

export function selectVariables(all) {
  const vars = Object.fromEntries(Object.entries(all).filter(([name, value]) => name.startsWith('CJ_') && !SKIP.test(name) && value !== ''));
  const problems = [];
  for (const [name, value] of Object.entries(vars)) {
    if (value.includes('${{')) problems.push(`${name}: é uma referência do Railway; copie o valor final`);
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

async function main([file, flag]) {
  if (!file) throw new Error('Informe o arquivo de variáveis: node deploy.mjs ~/central.env');
  const { vars, problems } = selectVariables(parseVariables(await fs.readFile(file, 'utf8')));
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
  console.log(`\nPASS. No Cloudflare Pages, defina CJ_INTAKE_BASE_URL = ${base}\nDepois apague o arquivo de variáveis: ${file}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => { console.error(`FAIL ${error.message}`); process.exit(1); });
}
