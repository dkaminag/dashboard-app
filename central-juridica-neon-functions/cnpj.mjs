// CNPJ, inclusive o formato com letras emitido desde julho de 2026. O servidor importa; a tela recebe a mesma regra sem o "export".
export const cnpjClean = value => String(value || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
export function cnpjValid(value) {
  const s = cnpjClean(value);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(s) || /^(.)\1{13}$/.test(s)) return false;
  const digit = n => { let sum = 0, weight = 2; for (let i = n - 1; i >= 0; i -= 1) { sum += (s.charCodeAt(i) - 48) * weight; weight = weight === 9 ? 2 : weight + 1; } const r = sum % 11; return r < 2 ? 0 : 11 - r; };
  return digit(12) === Number(s[12]) && digit(13) === Number(s[13]);
}
export const cnpjFormat = value => cnpjClean(value).replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
