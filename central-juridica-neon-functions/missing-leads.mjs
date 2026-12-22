// Uso: railway run ... -- node missing-leads.mjs (depois de node build.mjs)
// Diz quantos contatos dos bancos anteriores da v3.2 faltam no banco atual. Sessão somente leitura; não mostra dados pessoais.
import { createRequire } from 'node:module';
const { Client } = createRequire(new URL('./.build/runtime/package.json', import.meta.url))('pg');

async function readLeads(database) {
  const url = new URL(process.env.CJ_DATABASE_URL);
  if (process.env.CJ_PG_SSL === 'true') url.searchParams.set('sslmode', 'verify-full');
  url.pathname = `/${database}`;
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    await client.query('SET default_transaction_read_only = on');
    return (await client.query('SELECT lead_id, payload FROM central_juridica_leads')).rows;
  } finally {
    await client.end();
  }
}

const email = lead => String(lead.payload.email || '').trim().toLowerCase();
const phone = lead => String(lead.payload.phone || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
const looksLikeTest = lead => /@(.+\.)?(example\.(com|org|net)|[^@]+\.(test|invalid|example))$/.test(email(lead))
  || /\b(teste?s?|qa|smoke|synthetic|sint[eé]tic[oa]|e2e)\b/i.test(`${lead.payload.name || ''} ${lead.payload.organization || ''}`.replaceAll('_', ' '));

const current = await readLeads('central_juridica_v32_prod_r3');
const ids = new Set(current.map(lead => lead.lead_id));
const emails = new Set(current.map(email).filter(Boolean));
const phones = new Set(current.map(phone).filter(Boolean));

let failed = false;
for (const database of ['central_juridica_v32_prod', 'central_juridica_v32_prod_r2']) {
  try {
    const leads = await readLeads(database);
    const absent = leads.filter(lead => !ids.has(lead.lead_id));
    const missing = absent.filter(lead => !emails.has(email(lead)) && !phones.has(phone(lead)));
    const tests = missing.filter(looksLikeTest).length;
    console.log(`${database}: ${leads.length} contatos; ${leads.length - absent.length} já copiados, ${absent.length - missing.length} com o mesmo e-mail ou telefone no banco atual, ${missing.length} faltam (${tests} com sinais de teste, ${missing.length - tests} sem)`);
  } catch (error) {
    failed = true;
    console.log(`FAIL ${database}: não foi possível ler (${error.code || error.name})`);
  }
}
if (failed) process.exitCode = 1;
