// Uso: railway run ... -- node databases.mjs (depois de node build.mjs)
// Conta clientes, processos e contatos em todos os bancos do Neon da Central, inclusive os de versões antigas.
// Sessão somente leitura; mostra só quantidades.
import { createRequire } from 'node:module';
const { Client } = createRequire(new URL('./.build/runtime/package.json', import.meta.url))('pg');

async function query(database, run) {
  const url = new URL(process.env.CJ_DATABASE_URL);
  if (process.env.CJ_PG_SSL === 'true') url.searchParams.set('sslmode', 'verify-full');
  if (database) url.pathname = `/${database}`;
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    await client.query('SET default_transaction_read_only = on');
    return await run(async sql => (await client.query(sql)).rows);
  } finally {
    await client.end();
  }
}

const databases = await query('', sql => sql('SELECT datname FROM pg_database WHERE NOT datistemplate AND datallowconn ORDER BY datname'));
for (const { datname } of databases) {
  try {
    const parts = await query(datname, async sql => {
      const found = [];
      for (const [table, key, label] of [['clients', 'clients', 'clientes'], ['processes', 'processes', 'processos'], ['leads', 'leads', 'contatos']]) {
        const [{ exists }] = await sql(`SELECT to_regclass('public.central_juridica_${table}') IS NOT NULL AS exists`);
        if (exists) found.push(`${(await sql(`SELECT count(*)::int AS n FROM central_juridica_${table}`))[0].n} ${label}`);
        const [{ legacy }] = await sql("SELECT to_regclass('public.central_juridica_state') IS NOT NULL AS legacy");
        if (legacy) {
          const [row] = await sql(`SELECT coalesce(sum(jsonb_array_length(CASE WHEN jsonb_typeof(state->'${key}')='array' THEN state->'${key}' ELSE '[]' END)),0)::int AS n FROM central_juridica_state`);
          if (row.n) found.push(`${row.n} ${label} no formato antigo`);
        }
      }
      return found;
    });
    console.log(`${datname}: ${parts.join(', ') || 'sem tabelas da Central'}`);
  } catch (error) {
    console.log(`${datname}: não foi possível ler (${error.code || error.name})`);
  }
}
