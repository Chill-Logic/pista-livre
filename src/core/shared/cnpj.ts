/**
 * CNPJ helpers — suportam o formato LEGADO (14 dígitos) e o ALFANUMÉRICO novo
 * (IN RFB 2.229/2024, a partir de 07/2026): posições 1–12 aceitam A–Z e 0–9;
 * os 2 dígitos verificadores (13–14) continuam numéricos, calculados por
 * Módulo 11 usando o valor `ASCII(char) − 48` de cada caractere.
 */

/** Remove máscara (. / - espaços) e normaliza p/ maiúsculas. */
export function normalizeCnpj(v: string): string {
  return (v ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

/** Formata um CNPJ (normalizado) como AA.AAA.AAA/AAAA-DV. */
export function formatCnpj(v: string): string {
  const c = normalizeCnpj(v);
  if (c.length !== 14) return v;
  return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
}

// Pesos do Módulo 11 (sequência oficial do CNPJ).
const DV1_WEIGHTS = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const DV2_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

function charValue(ch: string): number {
  return ch.charCodeAt(0) - 48; // '0'-'9' → 0-9; 'A'-'Z' → 17-42
}

function checkDigit(base: string, weights: number[]): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sum += charValue(base[i]) * weights[i];
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
}

/** Valida CNPJ legado ou alfanumérico (charset, tamanho e dígitos verificadores). */
export function isValidCnpj(v: string): boolean {
  const c = normalizeCnpj(v);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(c)) return false;
  const dv1 = checkDigit(c.slice(0, 12), DV1_WEIGHTS);
  const dv2 = checkDigit(c.slice(0, 13), DV2_WEIGHTS);
  return dv1 === Number(c[12]) && dv2 === Number(c[13]);
}
