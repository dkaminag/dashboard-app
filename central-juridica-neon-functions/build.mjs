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

// A v3.2 grava os contatos do site e os serve em /api/leads, mas o painel não tinha tela para eles.
const app = path.join(work, 'runtime/public/app.js');
await replaceOnce(
  path.join(work, 'runtime/public/index.html'),
  '          <button data-view="clients">Clientes</button>\n',
  '          <button data-view="leads">Contatos do site</button>\n          <button data-view="clients">Clientes</button>\n'
);
await replaceOnce(app, "clients:'Clientes',tasks:", "leads:'Contatos do site',clients:'Clientes',tasks:");
await replaceOnce(app, "if(view==='clients') return await renderClients();", "if(view==='leads') return await renderLeads(); if(view==='clients') return await renderClients();");
await fs.appendFile(app, '\n' + await fs.readFile(path.join(here, 'leads-view.js'), 'utf8'));

// Intimações do DJEN: servidor em djen.mjs, consulta e tela em djen-view.js.
const server = path.join(work, 'runtime/src/server.mjs');
await fs.copyFile(path.join(here, 'djen.mjs'), path.join(work, 'runtime/src/djen.mjs'));
await replaceOnce(server, "import { publicLead, validateLeadInput, validateLeadUpdate } from './leads.mjs';", "import { publicLead, validateLeadInput, validateLeadUpdate } from './leads.mjs';\nimport { createDjen } from './djen.mjs';");
await replaceOnce(server, "const backupKeyring = loadBackupKeyring();\n", "const backupKeyring = loadBackupKeyring();\nconst djen = pool ? createDjen({ pool, auditKeyring, timeZone: process.env.CJ_TIMEZONE }) : null;\n");
await replaceOnce(server, "connect-src 'self';", "connect-src 'self' https://comunicaapi.pje.jus.br;");
await replaceOnce(server, "  if (req.method === 'GET' && url.pathname === '/api/evidence') {", `  if (djen && req.method === 'GET' && url.pathname === '/api/djen') {
    requirePermission(session, 'evidence:read');
    return json(res, 200, await djen.status(), requestId);
  }
  if (djen && req.method === 'PUT' && url.pathname === '/api/djen/oabs') {
    requirePermission(session, 'evidence:review');
    return json(res, 200, await djen.setOabs(await readBody(req, 4 * 1024), { user: session.user, requestId }), requestId);
  }
  if (djen && req.method === 'POST' && url.pathname === '/api/djen/import') {
    requirePermission(session, 'evidence:ingest');
    const body = await readBody(req, 2 * 1024 * 1024);
    return json(res, 200, await djen.importPeriod(body, { user: session.user, requestId, processes: await store.listProcesses() }), requestId);
  }

  if (req.method === 'GET' && url.pathname === '/api/evidence') {`);
await replaceOnce(
  path.join(work, 'runtime/public/index.html'),
  '          <button data-view="tasks">Tarefas & Prazos</button>\n',
  '          <button data-view="djen">Intimações</button>\n          <button data-view="tasks">Tarefas & Prazos</button>\n'
);
await replaceOnce(app, "clients:'Clientes',tasks:", "clients:'Clientes',djen:'Intimações',tasks:");
await replaceOnce(app, "if(view==='dashboard') return await renderDashboard();", "if(view==='dashboard'){ await renderDashboard(); djenNotice(); return; } if(view==='djen') return await renderDjen();");
for (const file of ['djen-prazo.js', 'djen-view.js']) await fs.appendFile(app, '\n' + await fs.readFile(path.join(here, file), 'utf8'));

// Atendimento: pasta do cliente, contrato e procuração, ata e atualização de débito. Sem tabela nova.
await fs.copyFile(path.join(here, 'indices.mjs'), path.join(work, 'runtime/src/indices.mjs'));
await replaceOnce(server, "import { createDjen } from './djen.mjs';", "import { createDjen } from './djen.mjs';\nimport { createIndices } from './indices.mjs';\nconst indices = createIndices();");
await replaceOnce(server, "  if (djen && req.method === 'GET' && url.pathname === '/api/djen') {", `  if (req.method === 'GET' && url.pathname === '/api/indices') {
    requirePermission(session, 'documents:read');
    return json(res, 200, await indices(), requestId);
  }
  if (djen && req.method === 'GET' && url.pathname === '/api/djen') {`);
await replaceOnce(
  path.join(work, 'runtime/public/index.html'),
  '          <button data-view="djen">Intimações</button>\n',
  '          <button data-view="atendimento">Atendimento</button>\n          <button data-view="djen">Intimações</button>\n'
);
await replaceOnce(app, "djen:'Intimações',tasks:", "atendimento:'Atendimento',djen:'Intimações',tasks:");
await replaceOnce(app, "if(view==='djen') return await renderDjen();", "if(view==='djen') return await renderDjen(); if(view==='atendimento') return await renderAtendimento();");
for (const file of ['debito.js', 'docx.js', 'atendimento-textos.js', 'atendimento-view.js']) await fs.appendFile(app, '\n' + await fs.readFile(path.join(here, file), 'utf8'));
await fs.appendFile(path.join(work, 'runtime/public/styles.css'), '\n.check-line{display:flex;align-items:center;gap:10px;font-weight:500;margin-top:8px}.check-line input{width:auto}\n.app>*{min-width:0}\n');

// Rotina: colar publicação, perícias, honorários vencidos e clientes sem notícia. Só tela, sobre as rotas que já existem.
await replaceOnce(
  path.join(work, 'runtime/public/index.html'),
  '          <button data-view="djen">Intimações</button>\n',
  '          <button data-view="rotina">Rotina</button>\n          <button data-view="djen">Intimações</button>\n'
);
await replaceOnce(app, "djen:'Intimações',tasks:", "rotina:'Rotina',djen:'Intimações',tasks:");
await replaceOnce(app, "if(view==='djen') return await renderDjen();", "if(view==='djen') return await renderDjen(); if(view==='rotina') return await renderRotina();");
for (const file of ['rotina.js', 'rotina-view.js']) await fs.appendFile(app, '\n' + await fs.readFile(path.join(here, file), 'utf8'));
await fs.appendFile(path.join(work, 'runtime/public/styles.css'), '\n[hidden]{display:none!important}.list-item .toolbar-actions{margin-top:10px}.deadline-months{display:flex;flex-wrap:wrap;gap:16px}.deadline-month{width:auto;min-width:0;border-collapse:collapse}.deadline-month caption{font-weight:700;text-align:left}.deadline-month th,.deadline-month td{padding:4px 7px;text-align:center;border:0}.deadline-month .day-start{outline:2px solid currentColor;outline-offset:-2px}.deadline-month .day-on{background:#dbe7f5;color:#12233a}.deadline-month .day-end{background:#12233a;color:#fff;font-weight:700}\n');

// Uso: menu agrupado, tela Hoje, edição de cadastros, importação de planilha e andamentos do DataJud.
const page = path.join(work, 'runtime/public/index.html');
const item = (view, label, hidden = '') => `<button data-view="${view}"${hidden}>${label}</button>`;
const nav = `<nav id="nav" aria-label="Menu">
          ${item('dashboard', 'Hoje')}
          <p class="nav-group">Prazos</p>${item('djen', 'Intimações')}${item('tasks', 'Tarefas e prazos')}
          <p class="nav-group">Casos</p>${item('processes', 'Processos')}${item('clients', 'Clientes')}${item('atendimento', 'Atendimento')}${item('agreements', 'Acordos')}${item('executions', 'Execuções')}
          <p class="nav-group">Escritório</p>${item('rotina', 'Rotina')}${item('finance', 'Financeiro')}${item('documents', 'Documentos')}${item('leads', 'Contatos do site')}
          <details id="navMore"><summary>Mais</summary>${item('reports', 'Relatórios')}${item('preventive', 'Trabalhista preventivo')}${item('evidence', 'Evidências')}${item('integrations', 'Integrações e IA')}${item('audit', 'Auditoria')}${item('users', 'Usuários', ' class="hidden"')}</details>
        </nav>`;
const html = await fs.readFile(page, 'utf8');
const views = text => [...text.matchAll(/data-view="(\w+)"/g)].map(m => m[1]).sort().join();
const oldNav = /<nav id="nav">[\s\S]*?<\/nav>/.exec(html)?.[0];
if (!oldNav || views(oldNav) !== views(nav)) throw new Error('PATCH_MISMATCH:menu');
await fs.writeFile(page, html.replace(oldNav, () => nav));
await replaceOnce(page, '<button id="logoutBtn" class="ghost">Sair</button>', '<div class="side-foot"><button id="ownPassword" class="ghost">Trocar minha senha</button><button id="logoutBtn" class="ghost">Sair</button></div>');
await replaceOnce(page, '    <main>\n', '    <button id="menuShade" aria-label="Fechar menu" hidden></button>\n    <main>\n');
await replaceOnce(page, '    </main>\n', '    </main>\n    <nav id="tabbar" aria-label="Atalhos"><button data-go="dashboard">Hoje</button><button data-go="djen">Intimações</button><button data-go="tasks">Tarefas</button><button data-go="processes">Processos</button><button id="menuOpen">Mais</button></nav>\n');
const appText = await fs.readFile(app, 'utf8');
// A política de segurança da página bloqueia estilo embutido; o espaçamento está em uso.css.
await fs.writeFile(app, appText.replace(/ style="margin-top:1[48]px"/g, ''));
for (const file of ['importar.js', 'uso-view.js']) await fs.appendFile(app, '\n' + await fs.readFile(path.join(here, file), 'utf8'));
await fs.appendFile(path.join(work, 'runtime/public/styles.css'), await fs.readFile(path.join(here, 'uso.css'), 'utf8'));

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
