// Monta dist/ com o mesmo runtime v3.2 e os mesmos patches do container certificado.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const backend = path.join(repo, 'dashboard-backend');
const work = path.join(here, '.build');
const dist = path.join(here, 'dist');

function run(command, args) {
  execFileSync(command, args, { cwd: work, stdio: 'inherit' });
}

async function replaceOnce(file, needle, replacement) {
  const source = await fs.readFile(file, 'utf8');
  if (source.split(needle).length !== 2) throw new Error(`PATCH_MISMATCH:${path.basename(file)}`);
  await fs.writeFile(file, source.replace(needle, () => replacement));
}

await fs.rm(work, { recursive: true, force: true });
await fs.rm(dist, { recursive: true, force: true });
await fs.cp(path.join(repo, 'central-juridica-railway-v3.2.0'), work, { recursive: true });
run('npm', ['run', 'build']);

// Mesma ordem de dashboard-backend/Dockerfile.central-juridica-v32-isolated.
for (const name of ['runtime-least-privilege', 'audit-keyring-compat', 'human-review']) {
  const file = `patch-central-juridica-v32-${name}.mjs`;
  await fs.copyFile(path.join(backend, file), path.join(work, file));
  run(process.execPath, [file]);
}

// O Neon suspende o banco ocioso. Sem este listener, a queda de uma conexão parada derruba o processo.
await replaceOnce(
  path.join(work, 'runtime/src/store-factory.mjs'),
  "  return { store: new PostgresStateStore(pool), backend: 'postgres', pool };",
  "  pool.on('error', error => console.error(JSON.stringify({ level: 'error', event: 'pg-idle-client-error', message: error.message })));\n" +
  "  return { store: new PostgresStateStore(pool), backend: 'postgres', pool };"
);

const binder = path.join(work, 'bind-runtime.mjs');
await fs.copyFile(path.join(backend, 'start-central-juridica-v32-isolated.mjs'), binder);
await replaceOnce(binder, "await import('./start.mjs');", '');

await fs.mkdir(dist);
await fs.cp(path.join(work, 'runtime'), path.join(dist, 'runtime'), { recursive: true });
await fs.copyFile(binder, path.join(dist, 'bind-runtime.mjs'));
for (const file of ['index.mjs', 'fetch-adapter.mjs']) await fs.copyFile(path.join(here, file), path.join(dist, file));
console.log(JSON.stringify({ event: 'neon-function-built', dist }));
