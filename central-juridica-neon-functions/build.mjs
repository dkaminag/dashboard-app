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

// Página, tema e letra próprios. A v3.2 trazia uma letra que não vinha junto, e cada aparelho mostrava outra.
const pub = path.join(work, 'runtime/public'), app = path.join(pub, 'app.js'), views = text => [...text.matchAll(/data-view="(\w+)"/g)].map(m => m[1]);
const pageText = await fs.readFile(path.join(here, 'pagina.html'), 'utf8'), missing = views(await fs.readFile(path.join(pub, 'index.html'), 'utf8')).filter(v => !views(pageText).includes(v));
if (missing.length) throw new Error(`PATCH_MISMATCH:menu:${missing}`);
for (const [from, to] of [['pagina.html', 'index.html'], ['tema.css', 'styles.css'], ['fonte.woff2', 'fonte.woff2'], ['marca.svg', 'marca.svg'], ['logo.svg', 'logo.svg'], ['logo.png', 'logo.png'], ['app.webmanifest', 'app.webmanifest'], ['sw.js', 'sw.js'], ['icone-192.png', 'icone-192.png'], ['icone-512.png', 'icone-512.png'], ['icone-cheio-512.png', 'icone-cheio-512.png'], ['icone-apple.png', 'icone-apple.png']]) await fs.copyFile(path.join(here, from), path.join(pub, to));
// A política de segurança da página bloqueia estilo embutido; o espaçamento está em tema.css.
await fs.writeFile(app, (await fs.readFile(app, 'utf8')).replace(/ style="margin-top:1[48]px"/g, ''));
// Um script só: a função declarada por último vale, e as telas daqui substituem as da v3.2.
await replaceOnce(app, 'async function renderIntegrations(){', 'async function integrationTools(){');
const SCREENS = ['djen-prazo.js', 'djen-view.js', 'debito.js', 'docx.js', 'atendimento-textos.js', 'atendimento-view.js', 'rotina.js', 'rotina-view.js', 'planilha.js', 'importar.js', 'cnpj.mjs', 'casos.js', 'vigilancia.js', 'uso-view.js', 'processo-view.js', 'agenda-view.js', 'telas-view.js', 'vigilancia-view.js', 'app-view.js'];
for (const file of SCREENS) await fs.appendFile(app, '\n' + (await fs.readFile(path.join(here, file), 'utf8')).replace(/^export /gm, ''));

// Intimações do DJEN: servidor em djen.mjs, consulta e tela em djen-view.js.
const server = path.join(work, 'runtime/src/server.mjs');
await fs.copyFile(path.join(here, 'djen.mjs'), path.join(work, 'runtime/src/djen.mjs'));
await replaceOnce(server, "import { publicLead, validateLeadInput, validateLeadUpdate } from './leads.mjs';", "import { publicLead, validateLeadInput, validateLeadUpdate } from './leads.mjs';\nimport { createDjen } from './djen.mjs';");
await replaceOnce(server, "const backupKeyring = loadBackupKeyring();\n", "const backupKeyring = loadBackupKeyring();\nconst djen = pool ? createDjen({ pool, auditKeyring, timeZone: process.env.CJ_TIMEZONE }) : null;\n");
await replaceOnce(server, "connect-src 'self';", "connect-src 'self' https://comunicaapi.pje.jus.br;");
await replaceOnce(server, "  if (req.method === 'GET' && url.pathname === '/api/evidence') {", `  if (djen && req.method === 'GET' && url.pathname === '/api/djen') {
    requirePermission(session, 'evidence:read');
    return json(res, 200, await djen.status({ clients: await store.listClients() }), requestId);
  }
  if (djen && req.method === 'PUT' && url.pathname === '/api/djen/oabs') {
    requirePermission(session, 'evidence:review');
    return json(res, 200, await djen.setOabs(await readBody(req, 4 * 1024), { user: session.user, requestId }), requestId);
  }
  if (djen && req.method === 'POST' && url.pathname === '/api/djen/import') {
    requirePermission(session, 'evidence:ingest');
    const body = await readBody(req, 2 * 1024 * 1024);
    return json(res, 200, await djen.importPeriod(body, { user: session.user, requestId, processes: await store.listProcesses(), clients: await store.listClients() }), requestId);
  }

  if (req.method === 'GET' && url.pathname === '/api/evidence') {`);
// Atendimento: pasta do cliente, contrato e procuração, ata e atualização de débito. Sem tabela nova.
await fs.copyFile(path.join(here, 'indices.mjs'), path.join(work, 'runtime/src/indices.mjs'));
await replaceOnce(server, "import { createDjen } from './djen.mjs';", "import { createDjen } from './djen.mjs';\nimport { createIndices } from './indices.mjs';\nconst indices = createIndices();");
await replaceOnce(server, "  if (djen && req.method === 'GET' && url.pathname === '/api/djen') {", `  if (req.method === 'GET' && url.pathname === '/api/indices') {
    requirePermission(session, 'documents:read');
    return json(res, 200, await indices(), requestId);
  }
  if (djen && req.method === 'GET' && url.pathname === '/api/djen') {`);
// Arquivos da tela: o navegador guarda e só baixa de novo quando mudam. As respostas de /api continuam sem cópia.
await replaceOnce(server, "'.svg': 'image/svg+xml',", "'.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json',");
await replaceOnce(server, `    const data = await fs.readFile(filePath);
    securityHeaders(res);
    res.statusCode = 200;
`, `    const data = await fs.readFile(filePath);
    securityHeaders(res);
    const tag = \`"\${crypto.createHash('sha256').update(data).digest('hex').slice(0, 32)}"\`;
    res.setHeader('ETag', tag);
    res.setHeader('Cache-Control', filePath.endsWith('.woff2') ? 'public, max-age=2592000' : 'no-cache');
    if (String(req.headers['if-none-match'] || '').replace(/^W\\//, '') === tag) { res.statusCode = 304; return res.end(); }
    res.statusCode = 200;
`);
await replaceOnce(path.join(work, 'runtime/src/domain.mjs'), "['Trabalhista', 'Cível', 'Consumidor', 'Empresarial', 'Preventivo']", "['Trabalhista', 'Cível', 'Consumidor', 'Família e sucessões', 'Previdenciário', 'Empresarial', 'Criminal', 'Administrativo e tributário', 'Preventivo', 'Outra']");

// Cliente com CNPJ, razão social, vigilância e data da última certidão trabalhista. Campos novos no registro que já existe.
await fs.copyFile(path.join(here, 'cnpj.mjs'), path.join(work, 'runtime/src/cnpj.mjs'));
await fs.writeFile(path.join(work, 'runtime/src/domain.mjs'), `import { cnpjFormat, cnpjValid } from './cnpj.mjs';\n${await fs.readFile(path.join(work, 'runtime/src/domain.mjs'), 'utf8')}`);
await replaceOnce(path.join(work, 'runtime/src/domain.mjs'), "  if (name.length < 2) return { ok: false, error: 'Nome do cliente é obrigatório.' };\n", `  if (name.length < 2) return { ok: false, error: 'Nome do cliente é obrigatório.' };
  if (input.cnpj && !cnpjValid(input.cnpj)) return { ok: false, error: 'CNPJ inválido. Confira os números.' };
  const watch = input.watch === true, legalName = normalizeText(input.legalName, 160);
  if (watch && (legalName || name).length < 4) return { ok: false, error: 'Para vigiar, escreva a razão social completa.' };
`);
await replaceOnce(path.join(work, 'runtime/src/domain.mjs'), "      type: normalizeText(input.type, 80) || 'Empresa',\n", `      type: normalizeText(input.type, 80) || 'Empresa',
      cnpj: input.cnpj ? cnpjFormat(input.cnpj) : '', legalName, watch, laborCheckedAt: input.laborCheckedAt ? normalizeDate(input.laborCheckedAt) : null,
`);

// PDF, imagem e texto podem abrir no navegador. Os outros tipos continuam só para baixar.
await replaceOnce(server, `    res.setHeader('Content-Type', document.mimeType);
    res.setHeader('Content-Length', bytes.length);
    res.setHeader('Content-Disposition', \`attachment;`, `    const inline = url.searchParams.get('ver') === '1' && /^(application\\/pdf|image\\/(png|jpeg)|text\\/plain)$/.test(document.mimeType);
    res.setHeader('Content-Type', document.mimeType === 'text/plain' ? 'text/plain; charset=utf-8' : document.mimeType);
    res.setHeader('Content-Length', bytes.length);
    res.setHeader('Content-Disposition', \`\${inline ? 'inline' : 'attachment'};`);

// Auditar processo respondia 500: a variável local "process" escondia process.env.
await replaceOnce(server, `    const process = db.processes.find(p => p.id === auditMatch[1]);
    if (!process) return json(res, 404, { error: 'Processo não encontrado.' }, requestId);
    const audit = auditProcess(process, new Date(), process.env.CJ_TIMEZONE || 'America/Sao_Paulo');
    await store.mutate(state => addAudit(state, session, requestId, 'AUDIT_LOCAL', 'process', process.id,`, `    const record = db.processes.find(p => p.id === auditMatch[1]);
    if (!record) return json(res, 404, { error: 'Processo não encontrado.' }, requestId);
    const audit = auditProcess(record, new Date(), process.env.CJ_TIMEZONE || 'America/Sao_Paulo');
    await store.mutate(state => addAudit(state, session, requestId, 'AUDIT_LOCAL', 'process', record.id,`);

// Editar cliente: mesma transação com auditoria dos demais cadastros.
const clientsFile = path.join(work, 'runtime/src/postgres-clients.mjs'), storeFile = path.join(work, 'runtime/src/postgres-store.mjs');
await fs.appendFile(clientsFile, `
export async function updateClient(q,x){const r=await q.query('UPDATE central_juridica_clients SET name=$2,status=$3,payload=$4::jsonb,updated_at=$5::timestamptz WHERE client_id=$1',[x.id,x.name,x.status,JSON.stringify(x),x.updatedAt]);if(Number(r.rowCount||0)!==1)throw new Error('CLIENT_NOT_FOUND');return clone(x);}
`);
await replaceOnce(storeFile, '  async findClientById(id) {', `  async updateDedicatedClient(clientRecord, auditFields) {
    const client = await this.pool.connect();
    try { await client.query('BEGIN'); await updateClient(client, clientRecord); const before = await readAuditState(client, { forUpdate: true }); const after = structuredClone(before); appendAuditEntry(after, auditFields, this.auditKeyring); await persistAuditDelta(client, before, after, this.auditKeyring); await client.query('COMMIT'); return clientRecord; }
    catch (error) { try { await client.query('ROLLBACK'); } catch {} throw error; } finally { client.release(); }
  }
  async findClientById(id) {`);
await fs.writeFile(storeFile, `import { updateClient } from './postgres-clients.mjs';\n${await fs.readFile(storeFile, 'utf8')}`);
await fs.copyFile(path.join(here, 'datajud.mjs'), path.join(work, 'runtime/src/datajud.mjs'));
await replaceOnce(server, "import { createDjen } from './djen.mjs';", "import { createDjen } from './djen.mjs';\nimport { createDatajud } from './datajud.mjs';\nconst datajud = createDatajud();");
await replaceOnce(server, "  if (req.method === 'GET' && url.pathname === '/api/leads') {", `  const clientMatch = url.pathname.match(/^\\/api\\/clients\\/([^/]+)$/);
  if (req.method === 'PATCH' && clientMatch && store.supportsDedicatedClients) {
    requirePermission(session, 'clients:write');
    const body = await readBody(req, 16 * 1024), current = await store.findClientById(clientMatch[1]);
    if (!current) return json(res, 404, { error: 'Cliente não encontrado.' }, requestId);
    const validation = validateClient({ ...current, ...body });
    if (!validation.ok) return json(res, 400, { error: validation.error }, requestId);
    const now = new Date().toISOString(), client = { ...current, ...validation.value, updatedAt: now };
    await store.updateDedicatedClient(client, { id: newId('audit'), action: 'UPDATE', entity: 'client', entityId: client.id, requestId, actor: { id: session.user.id, role: session.user.role }, detail: { fields: Object.keys(validation.value).filter(k => validation.value[k] !== current[k]) }, at: now });
    return json(res, 200, { client }, requestId);
  }

  const movesMatch = url.pathname.match(/^\\/api\\/processes\\/([^/]+)\\/andamentos$/);
  if (req.method === 'GET' && movesMatch) {
    requirePermission(session, 'processes:read');
    const record = await store.findProcessById(movesMatch[1]);
    if (!record) return json(res, 404, { error: 'Processo não encontrado.' }, requestId);
    return json(res, 200, await datajud(record.number), requestId);
  }

  if (req.method === 'GET' && url.pathname === '/api/leads') {`);

const binder = path.join(work, 'bind-runtime.mjs');
await fs.copyFile(path.join(backend, 'start-central-juridica-v32-isolated.mjs'), binder);
await replaceOnce(binder, "await import('./start.mjs');", '');

// Recusar dias inexistentes antes de gravar. Date sozinho normaliza 31/02.
for (const file of ['domain.mjs', 'finance.mjs']) {
  await replaceOnce(path.join(work,'runtime/src',file),
    'return Number.isNaN(d.getTime()) ? null : s;',
    'return Number.isNaN(d.getTime()) || d.toISOString().slice(0,10) !== s ? null : s;');
}
await replaceOnce(path.join(work,'runtime/src/preventive.mjs'),
  'return Number.isNaN(Date.parse(`${s}T00:00:00Z`))?null:s;',
  'const d=new Date(`${s}T00:00:00Z`);return Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==s?null:s;');

await fs.mkdir(dist);
await fs.cp(path.join(work, 'runtime'), path.join(dist, 'runtime'), { recursive: true });
await fs.copyFile(binder, path.join(dist, 'bind-runtime.mjs'));
for (const file of ['index.mjs', 'fetch-adapter.mjs']) await fs.copyFile(path.join(here, file), path.join(dist, file));
console.log(JSON.stringify({ event: 'neon-function-built', dist }));
