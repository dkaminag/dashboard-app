// Uso: railway run ... -- node backup.mjs (depois de node build.mjs)
// Refaz a cópia de recuperação: exporta cifrado, restaura no banco CJ_DR_DATABASE_URL e compara os dois.
// Substitui o conteúdo anterior da cópia; o banco principal só é lido.
// Antes, confere se a cópia anterior tem algum registro que falta no principal. Se tiver, para sem alterar nada.
import { createRequire } from 'node:module';
if (!process.env.CJ_DR_DATABASE_URL) throw new Error('CJ_DR_DATABASE_URL ausente.');
// As variáveis do Railway apontam para outro banco; o binder troca pelos bancos em uso da v3.2.
await import('./.build/bind-runtime.mjs');
const { Client } = createRequire(new URL('./.build/runtime/package.json', import.meta.url))('pg');

// Tabelas que a restauração apaga e regrava. Sessões, idempotência e auditoria não entram: divergem por natureza.
const TABLES = ['clients', 'leads', 'processes', 'tasks', 'agreements', 'execution_actions', 'financial_entries',
  'preventive_assessments', 'external_evidence', 'documents', 'document_blobs', 'users'].map(name => `central_juridica_${name}`);

async function readIds(databaseUrl) {
  const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    await client.query('SET default_transaction_read_only = on');
    const ids = new Map();
    for (const table of TABLES) {
      const { rows: [key] } = await client.query(
        `SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0]
         WHERE i.indrelid=to_regclass($1) AND i.indisprimary`, [`public.${table}`]);
      ids.set(table, key ? (await client.query(`SELECT "${key.attname}"::text AS id FROM ${table}`)).rows.map(row => row.id) : []);
    }
    return ids;
  } finally {
    await client.end();
  }
}

const [source, copy] = await Promise.all([readIds(process.env.CJ_DATABASE_URL), readIds(process.env.CJ_DR_DATABASE_URL)]);
if (!source.get('central_juridica_users').length) throw new Error('Banco principal sem usuários. Nada foi alterado.');
const onlyInCopy = TABLES.map(table => {
  const known = new Set(source.get(table));
  return [table.replace('central_juridica_', ''), copy.get(table).filter(id => !known.has(id)).length];
}).filter(([, count]) => count);
if (onlyInCopy.length) {
  console.log(`FAIL a cópia anterior tem registros que faltam no banco principal: ${onlyInCopy.map(([name, count]) => `${name} ${count}`).join(', ')}. Nada foi alterado.`);
  process.exit(1);
}
console.log('PASS a cópia anterior não tem nenhum registro que falte no banco principal.');

await import('./.build/final-drill.mjs');
