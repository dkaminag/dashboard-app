// Regras da vigilância de empresas: comparação de nomes e leitura da certidão trabalhista. Funções puras.
const LABOR_CHECK_DAYS = 7;
// "FICTÍCIA COMÉRCIO LTDA." e "Ficticia Comercio Ltda - ME" são o mesmo nome para a busca.
const companyKey = value => plain(value).replace(/[^a-z0-9]+/g, ' ').replace(/\b(ltda|limitada|me|epp|eireli|s a|sa|slu|em recuperacao judicial)\b/g, ' ').replace(/\s+/g, ' ').trim();
// O tribunal às vezes cadastra a empresa sem o tipo societário: a busca vai sem ele.
const searchName = value => String(value || '').replace(/([\s,.–-]+(ltda|limitada|me|epp|eireli|s\/a|s\.a|sa|slu|em recupera[çc][ãa]o judicial)\.?)+\s*$/i, '').trim();
// Não se sabe se o DJEN diferencia acento: nome acentuado é procurado das duas formas.
const searchNames = value => { const name = searchName(value); return [...new Set([name, name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')])]; };
// Semana só com homônimo é resposta válida; lista sem nenhum nome parecido indica filtro ignorado.
const nameNear = (found, wanted) => { const words = companyKey(wanted).split(' '); return companyKey(found).split(' ').includes(words.find(w => w.length >= 4) || words[0]); };
const nameMatches = (found, wanted) => { const a = ` ${companyKey(found)} `, b = companyKey(wanted); return b.length >= 3 && a.includes(` ${b} `); };

const laborDue = (clients, today) => clients.filter(c => c.watch && c.status !== 'Inativo' && c.type !== 'Pessoa física' && (!c.laborCheckedAt || daysBetween(c.laborCheckedAt, today) >= LABOR_CHECK_DAYS));

// Lê o texto copiado da certidão. Certidão de outra empresa é recusada; número com dígito errado fica à vista.
function readCertificate(text, client, processes) {
  const raw = String(text || ''), flat = plain(raw).replace(/\s+/g, ' ');
  if (flat.length < 10) throw new Error('Cole o texto da certidão.');
  const cnpjs = [...new Set((raw.toUpperCase().match(/(?<![0-9A-Z])[0-9A-Z]{2}\.?[0-9A-Z]{3}\.?[0-9A-Z]{3}\/?[0-9A-Z]{4}-?\d{2}(?!\d)/g) || []).filter(cnpjValid).map(cnpjClean))];
  const own = cnpjClean(client.cnpj), named = nameMatches(raw, client.legalName || client.name);
  // Matriz e filiais têm a mesma raiz de oito caracteres.
  if (own && cnpjs.length && !cnpjs.some(c => c.slice(0, 8) === own.slice(0, 8))) throw new Error('Esta certidão tem o CNPJ de outra empresa.');
  const found = [...new Set((raw.match(/\d{7}\s?-?\s?\d{2}\s?\.?\s?\d{4}\s?\.?\s?\d\s?\.?\s?\d{2}\s?\.?\s?\d{4}/g) || []).map(onlyDigits))], known = new Map(processes.map(p => [onlyDigits(p.number), p]));
  const numbers = found.filter(cnjCheck), none = !found.length && /(nao (constam?|possui|ha|existem?|foram encontrad)|nada consta|certidao negativa)/.test(flat) && !/(certidao positiva|constam? (os|as) seguintes)/.test(flat);
  if (!found.length && !none) throw new Error('Não achei número de processo nem a frase de que nada consta. Copie a certidão inteira e, se houver ação nela, cadastre pelo número.');
  return { none, confirmed: Boolean(own && cnpjs.length) || named, known: numbers.filter(n => known.has(n)).map(n => known.get(n)), missing: numbers.filter(n => !known.has(n)).map(cnjFormat), wrong: found.filter(n => !cnjCheck(n)).map(cnjFormat) };
}
