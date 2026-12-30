// Intimações do DJEN por OAB e pelo nome das empresas vigiadas. O CNJ recusa acesso de fora do Brasil e esta função roda nos EUA: quem consulta é o
// navegador do advogado (djen-view.js). Aqui só entram metadados, que viram evidência pendente de revisão humana.
import crypto from 'node:crypto';
import { metadataFingerprint } from './external-evidence.mjs';
import { insertExternalEvidence } from './postgres-external-evidence.mjs';
import { appendAuditEntry } from './audit-integrity.mjs';
import { persistAuditDelta, readAuditState } from './postgres-audit.mjs';

export const PROVIDER = 'DJEN';
const FIRST_DAYS = 30;
const OVERLAP_DAYS = 3; // reconsulta os últimos dias: publicação pode entrar depois da consulta da manhã
const MAX_ITEMS = 1000;
const MAX_OABS = 10;
const UFS = new Set('AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' '));
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const localDay = (now, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
const validDay = v => typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && addDays(v, 0) === v;
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// "PR 12.345", "12345/PR" e "OAB/PR 12345-A" viram PR12345 e PR12345-A. O sufixo fica: a busca do DJEN é exata.
export function normalizeOab(value) {
  const s = String(value || '').toUpperCase().replace(/OAB/g, '').replace(/[\s./]/g, '');
  const m = /^([A-Z]{2})-?(\d{1,7})(?:-?([A-Z]))?$/.exec(s) || (m => m && [m[0], m[3], m[1], m[2]])(/^(\d{1,7})(?:-([A-Z]))?-?([A-Z]{2})$/.exec(s));
  const number = m && m[2].replace(/^0+/, '');
  if (!m || !UFS.has(m[1]) || !number) throw fail(`OAB inválida: ${clean(value, 30) || 'vazia'}. Use, por exemplo, PR 12345.`);
  return `${m[1]}${number}${m[3] ? `-${m[3]}` : ''}`;
}

// Empresa vigiada: cliente ativo com a opção ligada. O período consultado fica na mesma tabela das OABs, em linha
// inativa. A chave leva o nome: se a razão social mudar, a busca recomeça dos últimos 30 dias.
export function watchList(clients = []) {
  return clients.filter(c => c.watch === true && c.status !== 'Inativo' && watchName(c).length >= 4)
    .map(c => ({ clientId: c.id, name: watchName(c), key: `NOME:${crypto.createHash('sha256').update(`${c.id}|${watchName(c).toUpperCase()}`).digest('hex').slice(0, 40)}` }));
}
const watchName = c => clean(c.legalName || c.name, 160);

export function windowStart(until, today) {
  return until ? addDays(until, -OVERLAP_DAYS) : addDays(today, 1 - FIRST_DAYS);
}

export function validateItem(input, { oab, watch = null, from, to, now, processByNumber = new Map() }) {
  const id = String(input?.id ?? '');
  const day = input?.date;
  if (!/^\d{1,15}$/.test(id)) throw fail('Comunicação sem identificador do DJEN.');
  if (!validDay(day) || day < from || day > to) throw fail(`Comunicação ${id} fora do período consultado.`);
  const digits = String(input.number || '').replace(/\D/g, '');
  const number = digits.length === 20 ? digits.replace(/^(\d{7})(\d\d)(\d{4})(\d)(\d\d)(\d{4})$/, '$1-$2.$3.$4.$5.$6') : clean(input.number, 40);
  const hash = /^[A-Za-z0-9_-]{1,200}$/.test(String(input.hash || '')) ? String(input.hash) : '';
  const court = clean(input.court, 20);
  const organ = clean(input.organ, 200);
  const kind = clean(input.kind, 60) || 'Comunicação';
  const document = clean(input.document, 60);
  const item = {
    id: `evd_${crypto.randomUUID()}`, provider: PROVIDER, externalId: id, kind,
    title: [input.cancelled === true && 'CANCELADA', number || 'Sem número', court, organ, document].filter(Boolean).join(' · ').slice(0, 500),
    occurredAt: new Date(`${day}T12:00:00-03:00`).toISOString(),
    proposedProcessId: (digits.length === 20 && processByNumber.get(digits)) || null,
    sourceReference: hash ? `https://comunicaapi.pje.jus.br/api/v1/comunicacao/${hash}/certidao` : null,
    reason: watch ? `Publicação localizada pelo nome ${watch.name}.` : `Publicação localizada pela OAB ${oab}.`,
    number, court, organ, documentType: document, availableOn: day, oab: watch ? '' : oab, watchClientId: watch?.clientId || null, cancelled: input.cancelled === true,
    status: 'Pendente', processId: null, reviewNote: null, reviewedAt: null, reviewedBy: null,
    ingestedAt: now, createdAt: now, updatedAt: now
  };
  item.metadataHash = metadataFingerprint(item);
  return item;
}

export function validateImport(body, { today }) {
  const oab = body?.watch ? '' : normalizeOab(body?.oab);
  const { from, to, items } = body;
  if (!validDay(from) || !validDay(to) || from > to || to > today) throw fail('Período da consulta inválido.');
  if (!Array.isArray(items) || items.length > MAX_ITEMS) throw fail(`Envie até ${MAX_ITEMS} comunicações por período.`);
  return { oab, from, to, items };
}

// A consulta só avança se emendar na anterior: um buraco no período esconderia intimação.
export function nextUntil(until, from, to, today) {
  if (from > (until ? addDays(until, 1) : addDays(today, 2 - FIRST_DAYS))) throw fail('Há dias sem consulta antes deste período. Consulte de novo.', 409);
  return until && until > to ? until : to;
}

export function createDjen({ pool, auditKeyring, timeZone = 'America/Sao_Paulo' }) {
  let prepared;
  const prepare = () => (prepared ??= pool.query(`CREATE TABLE IF NOT EXISTS central_juridica_djen_oabs(
      oab text PRIMARY KEY, active boolean NOT NULL DEFAULT TRUE, until date NULL, last_run_at timestamptz NULL)`)
    .catch(error => { prepared = undefined; throw error; }));

  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('central-juridica-djen'))");
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { client.release(); }
  }

  async function audit(client, { action, entityId, detail, user, requestId, now }) {
    const before = await readAuditState(client, { forUpdate: true });
    const after = structuredClone(before);
    appendAuditEntry(after, { id: `audit_${crypto.randomUUID()}`, action, entity: 'djen', entityId, requestId, actor: { id: user.id, role: user.role }, detail, at: now }, auditKeyring);
    await persistAuditDelta(client, before, after, auditKeyring);
  }

  const listOabs = async (q, today) => (await q.query(
    "SELECT oab, to_char(until,'YYYY-MM-DD') AS until, last_run_at FROM central_juridica_djen_oabs WHERE active ORDER BY oab"
  )).rows.map(r => ({ oab: r.oab, until: r.until, lastRunAt: r.last_run_at, from: windowStart(r.until, today), checkedToday: Boolean(r.until && r.until >= today) }));

  return {
    async status({ clients = [] } = {}) {
      await prepare();
      const today = localDay(new Date(), timeZone);
      // Se passar do limite, ficam de fora as mais novas: a pendente mais antiga é a que pode estar vencendo.
      const { rows } = await pool.query("SELECT payload FROM central_juridica_external_evidence WHERE provider=$1 ORDER BY (status='Pendente') DESC, CASE WHEN status='Pendente' THEN occurred_at END, occurred_at DESC, evidence_id LIMIT 500", [PROVIDER]);
      const { rows: [{ pending }] } = await pool.query("SELECT count(*)::int AS pending FROM central_juridica_external_evidence WHERE provider=$1 AND status='Pendente'", [PROVIDER]);
      const fields = ['id', 'kind', 'number', 'court', 'organ', 'documentType', 'availableOn', 'oab', 'watchClientId', 'cancelled', 'status', 'processId', 'proposedProcessId', 'reviewNote', 'sourceReference'];
      const watches = watchList(clients), runs = new Map((await pool.query("SELECT oab, to_char(until,'YYYY-MM-DD') AS until FROM central_juridica_djen_oabs WHERE oab=ANY($1)", [watches.map(w => w.key)])).rows.map(r => [r.oab, r.until]));
      return { today, oabs: await listOabs(pool, today), watches: watches.map(({ key, ...w }) => { const until = runs.get(key) || null; return { ...w, until, from: windowStart(until, today), checkedToday: Boolean(until && until >= today) }; }), pending, items: rows.map(r => Object.fromEntries(fields.map(f => [f, r.payload[f] ?? null]))) };
    },

    async setOabs(body, { user, requestId }) {
      if (!Array.isArray(body?.oabs) || body.oabs.length > MAX_OABS) throw fail(`Informe até ${MAX_OABS} inscrições.`);
      const oabs = [...new Set(body.oabs.map(normalizeOab))].sort();
      await prepare();
      const now = new Date();
      return transaction(async client => {
        await client.query('UPDATE central_juridica_djen_oabs SET active=FALSE WHERE active');
        for (const oab of oabs) await client.query('INSERT INTO central_juridica_djen_oabs(oab) VALUES($1) ON CONFLICT(oab) DO UPDATE SET active=TRUE', [oab]);
        await audit(client, { action: 'DJEN_OABS_UPDATED', entityId: 'oabs', detail: { oabs }, user, requestId, now: now.toISOString() });
        return { oabs: await listOabs(client, localDay(now, timeZone)) };
      });
    },

    async importPeriod(body, { user, requestId, processes, clients = [] }) {
      await prepare();
      const now = new Date();
      const today = localDay(now, timeZone);
      const { oab, from, to, items } = validateImport(body, { today });
      const watch = body.watch ? watchList(clients).find(w => w.clientId === body.watch) : null;
      if (body.watch && !watch) throw fail('Esta empresa não está marcada para vigilância.', 409);
      const key = watch ? watch.key : oab;
      const processByNumber = new Map(processes.map(p => [String(p.number || '').replace(/\D/g, ''), p.id]));
      const valid = [...new Map(items.map(i => validateItem(i, { oab, watch, from, to, now: now.toISOString(), processByNumber })).map(i => [i.externalId, i])).values()];
      return transaction(async client => {
        if (watch) await client.query('INSERT INTO central_juridica_djen_oabs(oab,active) VALUES($1,FALSE) ON CONFLICT(oab) DO NOTHING', [key]);
        const { rows } = await client.query("SELECT to_char(until,'YYYY-MM-DD') AS until FROM central_juridica_djen_oabs WHERE oab=$1 AND (active OR $2) FOR UPDATE", [key, Boolean(watch)]);
        if (!rows.length) throw fail('Esta OAB não está cadastrada para consulta.', 409);
        const until = nextUntil(rows[0].until, from, to, today);
        const known = new Set((await client.query('SELECT external_id FROM central_juridica_external_evidence WHERE provider=$1 AND external_id=ANY($2)', [PROVIDER, valid.map(i => i.externalId)])).rows.map(r => r.external_id));
        const fresh = valid.filter(i => !known.has(i.externalId));
        for (const item of fresh) await insertExternalEvidence(client, { ...item, createdBy: user.id });
        await client.query('UPDATE central_juridica_djen_oabs SET until=$2::date, last_run_at=$3 WHERE oab=$1', [key, until, now]);
        await audit(client, { action: 'DJEN_PERIOD_IMPORTED', entityId: watch ? watch.clientId : oab, detail: { ...(watch ? { name: watch.name } : {}), from, to, received: valid.length, created: fresh.length, contentStored: false }, user, requestId, now: now.toISOString() });
        return { created: fresh.length, received: valid.length, until };
      });
    }
  };
}
