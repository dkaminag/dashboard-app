// Prazo sugerido em dias úteis, para intimação publicada no DJEN. Mesma regra de scripts/prazo_processual.py do SAN
// (commit c9bf2f3), que guarda a fonte oficial de cada calendário; os casos de djen-prazo.casos.json saem de lá.
// Limite seguro: só fins de semana, feriados nacionais e a suspensão de 20/12 a 20/01 (CPC, art. 220).
const PRAZO_CALENDARS = {
  tjpr: { until: '2027-12-19', days: '2026-02-16 2026-02-17 2026-04-02 2026-04-03 2026-04-20 2026-06-04 2026-06-05 2026-10-30 2026-12-18 2027-02-08 2027-02-09 2027-03-25 2027-03-26 2027-05-27 2027-05-28 2027-09-06 2027-10-11 2027-10-29 2027-11-01 2027-12-17' },
  trt9: { until: '2027-12-19', days: '2026-12-18 2027-01-21 2027-01-22 2027-02-08 2027-02-09 2027-02-10 2027-03-24 2027-03-25 2027-03-26 2027-05-27 2027-05-28 2027-08-13 2027-09-06 2027-10-11 2027-10-29 2027-11-01 2027-12-17' },
  stj: { until: '2027-12-19', days: '2027-01-21 2027-01-22 2027-01-23 2027-01-24 2027-01-25 2027-01-26 2027-01-27 2027-01-28 2027-01-29 2027-01-30 2027-01-31 2027-02-08 2027-02-09 2027-03-24 2027-03-25 2027-03-26 2027-05-27 2027-05-28 2027-08-11 2027-09-06 2027-10-11 2027-10-29 2027-11-01 2027-12-08' }
};
const PRAZO_HOLIDAYS = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);

function prazoCount(availableOn, days, extra) {
  const next = d => new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const open = d => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) && !PRAZO_HOLIDAYS.has(d.slice(5)) && !extra.has(d);
  const counts = d => open(d) && d.slice(5) < '12-20' && d.slice(5) > '01-20';
  const advance = (d, test) => { do d = next(d); while (!test(d)); return d; };
  const published = advance(availableOn, open);
  const start = advance(published, counts);
  let end = start;
  for (let i = 1; i < days; i += 1) end = advance(end, counts);
  return { published, start, end };
}

function prazoSuggest(availableOn, days, court = '') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(availableOn) || !Number.isInteger(days) || days < 1 || days > 180) throw new Error('Informe de 1 a 180 dias úteis.');
  const safe = prazoCount(availableOn, days, new Set());
  const calendar = Object.hasOwn(PRAZO_CALENDARS, court.toLowerCase()) ? PRAZO_CALENDARS[court.toLowerCase()] : null;
  const withCourt = calendar && prazoCount(availableOn, days, new Set(calendar.days.split(' ')));
  return { ...safe, courtEnd: withCourt && withCourt.end <= calendar.until ? withCourt.end : null };
}
