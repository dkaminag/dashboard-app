// Guarda as variáveis do projeto do Railway em um arquivo cifrado com senha e as usa sem depender do Railway.
//   node vault.mjs save ARQUIVO                      lê todos os serviços e ambientes, cifra e testa a leitura
//   node vault.mjs run ARQUIVO -- node diagnose.mjs  roda um comando com as variáveis da Central
// Mostra só nomes e quantidades, nunca valores. Não altera nem apaga nada no Railway.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const PROJECT = '3bea1a5c-b620-4680-96bb-9312e3d69567';
const CENTRAL = 'production/central-juridica-v3-2-prod';
const EXPECTED = {
  [CENTRAL]: ['CJ_DATABASE_URL', 'CJ_DR_DATABASE_URL', 'CJ_RUNTIME_DB_PASSWORD', 'CJ_INTAKE_TOKEN', 'CJ_IDEMPOTENCY_KEY', 'CJ_ADMIN_PASSWORD',
    'CJ_AUDIT_KEY', 'CJ_MFA_KEY', 'CJ_DOCUMENT_KEY', 'CJ_BACKUP_KEY'],
  'production/central-juridica-v3-1-1': ['LEGAL_DATA_KEY_B64', 'LEGAL_PASSWORD_PEPPER']
};
const MARK = 'VAULT_EMIT:';
const KDF = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const self = fileURLToPath(import.meta.url);

const deriveKey = (password, salt) => crypto.scryptSync(password.normalize('NFC'), salt, 32, KDF);

function encrypt(data, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(password, salt), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return JSON.stringify({
    format: 'central-juridica-vault/1', cipher: 'aes-256-gcm', kdf: 'scrypt N=131072 r=8 p=1',
    salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), body: body.toString('base64')
  }) + '\n';
}

function decrypt(text, password) {
  const file = JSON.parse(text);
  if (file.format !== 'central-juridica-vault/1') throw new Error('Este arquivo não é um cofre da Central.');
  const bytes = name => Buffer.from(file[name], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(password, bytes('salt')), bytes('iv'), { authTagLength: 16 });
  decipher.setAuthTag(bytes('tag'));
  try {
    return JSON.parse(Buffer.concat([decipher.update(bytes('body')), decipher.final()]).toString('utf8'));
  } catch {
    throw new Error('Senha errada ou arquivo danificado.');
  }
}

// Lê a senha sem mostrá-la.
function askPassword(label) {
  const { stdin, stderr } = process;
  if (!stdin.isTTY) throw new Error('Execute em um terminal, para digitar a senha.');
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (settle, result) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stderr.write('\n');
      settle(result);
    };
    const onData = chunk => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return finish(resolve, value);
        if (char === '\u0003') return finish(reject, new Error('Cancelado.'));
        if (char === '\u007f' || char === '\b') value = [...value].slice(0, -1).join('');
        else if (char >= ' ') value += char;
      }
    };
    stderr.write(label);
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

// Ambiente mínimo: o que o filho receber além disto veio do Railway.
const baseEnv = Object.fromEntries(['PATH', 'HOME', 'HTTPS_PROXY', 'NODE_EXTRA_CA_CERTS'].filter(name => process.env[name]).map(name => [name, process.env[name]]));

function railway(args) {
  return new Promise(resolve => {
    const child = spawn('npx', ['--yes', '@railway/cli', ...args], { env: baseEnv, stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
    child.once('error', () => resolve(null));
    child.once('close', code => resolve(code === 0 ? output : null));
  });
}

function findProject(value) {
  if (!value || typeof value !== 'object') return null;
  if (value.id === PROJECT && value.services) return value;
  for (const item of Object.values(value)) {
    const found = findProject(item);
    if (found) return found;
  }
  return null;
}

async function readRailway() {
  const listing = await railway(['list', '--json']);
  if (!listing) throw new Error('O Railway não respondeu. Rode "railway login --browserless" e repita.');
  const project = findProject(JSON.parse(listing.slice(listing.search(/[[{]/))));
  if (!project) throw new Error('Projeto da Central não encontrado nesta conta do Railway.');
  const nodes = connection => connection.edges.map(edge => edge.node);

  const saved = {};
  const failed = [];
  for (const environment of nodes(project.environments)) {
    await Promise.all(nodes(project.services).map(async service => {
      const name = `${environment.name}/${service.name}`;
      const output = await railway(['run', '--no-local', '-p', PROJECT, '-e', environment.id, '-s', service.id, '--', process.execPath, self, 'emit']);
      const line = output?.split('\n').find(text => text.startsWith(MARK));
      if (line) saved[name] = JSON.parse(line.slice(MARK.length));
      else failed.push(name);
    }));
  }
  return { saved, failed };
}

async function save(file) {
  if (await fs.stat(file).catch(() => null)) throw new Error(`${file} já existe. Escolha outro nome; nada foi alterado.`);
  console.log('Lendo as variáveis do Railway…');
  const { saved, failed } = await readRailway();
  let complete = !failed.length;
  for (const [name, vars] of Object.entries(saved).sort()) {
    const volume = vars.RAILWAY_VOLUME_NAME || vars.RAILWAY_VOLUME_MOUNT_PATH;
    if (volume) complete = false;
    console.log(`${name}: ${Object.keys(vars).filter(key => !key.startsWith('RAILWAY_')).length} variáveis${volume ? '; ATENÇÃO: tem disco com dados no Railway, que este arquivo não guarda' : ''}`);
  }
  for (const name of failed) console.log(`FAIL ${name}: não foi possível ler`);
  for (const [name, keys] of Object.entries(EXPECTED)) {
    // Cada chave pode estar na forma simples ou no chaveiro (_KEYRING).
    const missing = keys.filter(key => !saved[name]?.[key] && !(key.endsWith('_KEY') && saved[name]?.[`${key}RING`]));
    if (missing.length) complete = false;
    console.log(missing.length ? `FAIL ${name}: faltam ${missing.join(', ')}` : `PASS ${name}: chaves essenciais presentes`);
  }
  if (!saved[CENTRAL]) throw new Error('As variáveis da Central não foram lidas. Nenhum arquivo foi criado.');

  let password;
  for (;;) {
    password = await askPassword('Crie uma senha para o arquivo (mínimo 14 caracteres; ela não aparece): ');
    if ([...password].length < 14) console.log('Senha curta. Use pelo menos 14 caracteres.');
    else if (password !== await askPassword('Repita a senha: ')) console.log('As senhas não são iguais. Tente de novo.');
    else break;
  }
  await fs.writeFile(file, encrypt(saved, password), { mode: 0o600, flag: 'wx' });
  const restored = decrypt(await fs.readFile(file, 'utf8'), password);
  if (JSON.stringify(restored) !== JSON.stringify(saved)) throw new Error('A leitura de teste não conferiu. Não use este arquivo.');
  console.log(`PASS arquivo cifrado e lido de volta: ${file}`);
  console.log(complete ? 'PASS cópia completa do que o Railway entregou.' : 'FAIL cópia incompleta. Não apague o projeto do Railway.');
  if (!complete) process.exitCode = 1;
}

async function run(file, command) {
  const text = await fs.readFile(file, 'utf8');
  const vars = decrypt(text, await askPassword('Senha do arquivo: '))[CENTRAL];
  const cj = Object.fromEntries(Object.entries(vars).filter(([name]) => name.startsWith('CJ_')));
  const result = spawnSync(command[0], command.slice(1), { env: { ...process.env, ...cj }, stdio: 'inherit' });
  if (result.error) throw new Error(`Não foi possível executar ${command[0]}.`);
  process.exitCode = result.status ?? 1;
}

function emit() {
  if (process.stdout.isTTY) throw new Error('Uso interno: mostraria valores.');
  const own = /^(npm_.*|PATH|HOME|HTTPS_PROXY|NODE_EXTRA_CA_CERTS|INIT_CWD|NODE|EDITOR|COLOR|PWD|OLDPWD|SHLVL|_)$/;
  process.stdout.write(`${MARK}${JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([name]) => !own.test(name))))}\n`);
}

const [mode, file, separator, ...command] = process.argv.slice(2);
try {
  if (mode === 'emit') emit();
  else if (mode === 'save' && file) await save(file);
  else if (mode === 'run' && file && separator === '--' && command.length) await run(file, command);
  else throw new Error('Uso: node vault.mjs save ARQUIVO | node vault.mjs run ARQUIVO -- comando');
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
}
