// IPCA (SGS 433) e taxa legal (SGS 29543) do Banco Central, para a atualização de débito.
const SERIES = { ipca: 433, taxaLegal: 29543 };
const START = '01/08/2024'; // a taxa legal da Lei 14.905/2024 começa em agosto de 2024
const TTL_MS = 6 * 3600000;

export function parseSeries(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('SERIE_VAZIA');
  const out = {};
  for (const row of rows) {
    const m = /^01\/(\d{2})\/(\d{4})$/.exec(row?.data || '');
    const value = Number(row?.valor);
    if (!m || row.valor === '' || row.valor == null || !Number.isFinite(value) || Math.abs(value) > 20) throw new Error('SERIE_INVALIDA');
    out[`${m[2]}-${m[1]}`] = value;
  }
  return out;
}

export function createIndices({ fetchFn = fetch, now = Date.now } = {}) {
  let cache = null;
  const load = async code => {
    const end = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(now());
    const res = await fetchFn(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados?formato=json&dataInicial=${START}&dataFinal=${end}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`BCB_${res.status}`);
    return parseSeries(await res.json());
  };
  return async function indices() {
    if (cache && now() - cache.at < TTL_MS) return cache.value;
    try {
      const [ipca, taxaLegal] = await Promise.all([load(SERIES.ipca), load(SERIES.taxaLegal)]);
      cache = { at: now(), value: { source: 'Banco Central do Brasil, SGS 433 (IPCA) e 29543 (taxa legal)', fetchedAt: new Date(now()).toISOString(), ipca, taxaLegal } };
      return cache.value;
    } catch (error) {
      throw Object.assign(new Error('O Banco Central não respondeu. Tente em alguns minutos; nenhum índice foi estimado.'), { status: 503, cause: error });
    }
  };
}
