// Andamentos públicos pelo DataJud (CNJ). Envia só o número do processo; nada é gravado.
// Fonte: https://datajud-wiki.cnj.jus.br/api-publica/ (lida em 29/12/2026). A chave é pública e divulgada pelo CNJ,
// que pode trocá-la: nesse caso, atualize aqui ou defina CJ_DATAJUD_KEY.
const PUBLIC_KEY = 'TXpyMllLSUJIOW84aDU4bldtY2M6ZnQxaTN0WkxRcENaanQzWU9aRGw2dw==';
const STATES = 'ac al ap am ba ce dft es go ma mt ms mg pa pb pr pe pi rj rn rs ro rr sc se sp to'.split(' ');
const fail = (status, message) => Object.assign(new Error(message), { status });

export function cnjValid(number) {
  const d = String(number || '').replace(/\D/g, '');
  return d.length === 20 && BigInt(d.slice(0, 7) + d.slice(9) + d.slice(7, 9)) % 97n === 1n;
}

export function datajudAlias(number) {
  const d = String(number || '').replace(/\D/g, ''), branch = d[13], court = Number(d.slice(14, 16));
  if (branch === '3' && court === 0) return 'stj';
  if (branch === '4' && court >= 1 && court <= 6) return `trf${court}`;
  if (branch === '5') return court === 0 ? 'tst' : court <= 24 ? `trt${court}` : null;
  if (branch === '8') return STATES[court - 1] ? `tj${STATES[court - 1]}` : null;
  return null;
}

export function createDatajud({ fetchImpl = globalThis.fetch, key = process.env.CJ_DATAJUD_KEY || PUBLIC_KEY, timeoutMs = 20000 } = {}) {
  return async number => {
    if (!cnjValid(number)) throw fail(400, 'O número deste processo não é um número CNJ válido. Corrija o cadastro.');
    const digits = number.replace(/\D/g, ''), alias = datajudAlias(digits);
    if (!alias) throw fail(400, 'A consulta de andamentos ainda não cobre este tribunal.');
    let res, body;
    try {
      res = await fetchImpl(`https://api-publica.datajud.cnj.jus.br/api_publica_${alias}/_search`, {
        method: 'POST', headers: { Authorization: `APIKey ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ size: 10, query: { match: { numeroProcesso: digits } } }), signal: AbortSignal.timeout(timeoutMs)
      });
      body = await res.json().catch(() => null);
    } catch { throw fail(503, 'O DataJud não respondeu. Tente mais tarde ou consulte o site do tribunal.'); }
    if (res.status === 401 || res.status === 403) throw fail(502, 'O CNJ recusou a consulta. A chave pública do DataJud pode ter mudado.');
    if (res.status === 429) throw fail(503, 'O DataJud limitou as consultas. Tente em alguns minutos.');
    if (!res.ok || body?.timed_out || !Array.isArray(body?.hits?.hits)) throw fail(503, 'O DataJud está com erro. Tente mais tarde.');
    const records = body.hits.hits.map(h => h._source).filter(s => s && String(s.numeroProcesso).replace(/\D/g, '') === digits).map(s => ({
      degree: s.grau || '', className: s.classe?.nome || '', organ: s.orgaoJulgador?.nome || '', updatedAt: s.dataHoraUltimaAtualizacao || null,
      movements: (s.movimentos || []).map(m => ({ at: m.dataHora || null, name: m.nome || 'Movimento', detail: (m.complementosTabelados || []).map(c => c.nome).filter(Boolean).join(', ') }))
        .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 15)
    }));
    return { court: alias.toUpperCase(), records };
  };
}
