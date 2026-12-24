// Atualização de débito civil sem índice nem juros próprios: IPCA (CC, art. 389, p. único) e taxa legal (CC, art. 406;
// Resolução CMN 5.171/2024: juros simples, taxa do mês dividida pelos dias corridos do mês). Só a partir de 30/08/2024.
const DEBT_START = '2024-08-30';
const debtMonth = day => day.slice(0, 7);
const debtNextMonth = month => { const [y, m] = month.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
const debtDays = month => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const debtValid = day => /^\d{4}-\d{2}-\d{2}$/.test(day || '') && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;
const debtRound = value => Math.round((value + Number.EPSILON) * 100) / 100;
const debtBr = month => month.split('-').reverse().join('/');

function debtUpdate({ principal, from, to, interestFrom, interest = 'legal', monthlyRate = 0, penalty = 0, art523 = false }, { ipca, taxaLegal }) {
  if (!(principal > 0)) throw new Error('Informe o valor principal.');
  const mora = interestFrom || from;
  if (![from, to, mora].every(debtValid)) throw new Error('Informe datas válidas.');
  if (from < DEBT_START || mora < DEBT_START) throw new Error('Só calculo a partir de 30/08/2024. O período anterior depende do índice fixado na decisão ou no tribunal.');
  if (to < from || to < mora) throw new Error('A data final deve ser posterior às iniciais.');
  if (interest === 'contract' && !(monthlyRate >= 0 && monthlyRate <= 20)) throw new Error('Juros ao mês inválidos.');
  if (!(penalty >= 0 && penalty <= 100)) throw new Error('Multa inválida.');
  let factor = 1, rate = 0;
  const rows = [];
  const first = debtMonth(from < mora ? from : mora), last = debtMonth(to);
  for (let month = first; month <= last; month = debtNextMonth(month)) {
    // Correção: índice de cada mês, do mês da data-base até o anterior ao da data final.
    let index = null;
    if (month >= debtMonth(from) && month < last) {
      if (ipca[month] === undefined) throw new Error(`IPCA de ${debtBr(month)} ainda não divulgado. Use uma data final anterior.`);
      index = ipca[month];
      factor *= 1 + index / 100;
    }
    // Juros: exclui o dia inicial e inclui o final.
    const total = debtDays(month);
    const begin = month < debtMonth(mora) ? total : month === debtMonth(mora) ? Number(mora.slice(8)) : 0;
    const end = month === last ? Number(to.slice(8)) : total;
    const days = Math.max(0, end - begin);
    let monthRate = 0;
    if (interest !== 'none' && days) {
      if (interest === 'legal' && taxaLegal[month] === undefined) throw new Error(`Taxa legal de ${debtBr(month)} ainda não divulgada. Use uma data final anterior.`);
      monthRate = (interest === 'legal' ? taxaLegal[month] : monthlyRate) * days / total;
      rate += monthRate;
    }
    rows.push({ month, index, factor, days: interest === 'none' ? 0 : days, monthRate, rate });
  }
  const corrected = debtRound(principal * factor);
  const interestValue = debtRound(corrected * rate / 100);
  const penaltyValue = debtRound(corrected * penalty / 100);
  const subtotal = debtRound(corrected + interestValue + penaltyValue);
  const fine523 = art523 ? debtRound(subtotal * 0.1) : 0;
  return { factor, corrected, rate, interestValue, penaltyValue, subtotal, fine523, fees523: fine523, total: debtRound(subtotal + fine523 * 2), rows };
}
