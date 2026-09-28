/** Input masks for the UI (pure formatting). Validation lives in core/shared. */

import { onlyDigits } from "@/core/shared/cpf";

export { onlyDigits };

/** 000.000.000-00 */
export function maskCpf(v: string): string {
  const c = onlyDigits(v).slice(0, 11);
  let out = c.slice(0, 3);
  if (c.length > 3) out += "." + c.slice(3, 6);
  if (c.length > 6) out += "." + c.slice(6, 9);
  if (c.length > 9) out += "-" + c.slice(9, 11);
  return out;
}

/** (00) 00000-0000 (celular) ou (00) 0000-0000 (fixo). */
export function maskPhone(v: string): string {
  const c = onlyDigits(v).slice(0, 11);
  const ddd = c.slice(0, 2);
  if (c.length <= 2) return ddd ? `(${ddd}` : "";
  const rest = c.slice(2);
  const firstLen = rest.length > 8 ? 5 : 4; // 9 dígitos = celular
  const p1 = rest.slice(0, firstLen);
  const p2 = rest.slice(firstLen);
  return p2 ? `(${ddd}) ${p1}-${p2}` : `(${ddd}) ${p1}`;
}

/** 00000-000 */
export function maskCep(v: string): string {
  const c = onlyDigits(v).slice(0, 8);
  return c.length > 5 ? `${c.slice(0, 5)}-${c.slice(5)}` : c;
}

/** 00.000.000-0 (aceita X como dígito verificador final). */
export function maskRg(v: string): string {
  const c = v
    .replace(/[^\dxX]/g, "")
    .toUpperCase()
    .slice(0, 9);
  let out = c.slice(0, 2);
  if (c.length > 2) out += "." + c.slice(2, 5);
  if (c.length > 5) out += "." + c.slice(5, 8);
  if (c.length > 8) out += "-" + c.slice(8, 9);
  return out;
}

/**
 * 00.000.000/0000-00 — aceita o CNPJ ALFANUMÉRICO (IN RFB 2.229/2024): as 12
 * primeiras posições admitem A–Z e 0–9; os 2 dígitos verificadores seguem
 * numéricos, então letra digitada ali é descartada.
 */
export function maskCnpj(v: string): string {
  const raw = (v ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  const base = raw.slice(0, 12);
  const dv = raw.slice(12).replace(/\D/g, "").slice(0, 2);
  const c = base + dv;

  let out = c.slice(0, 2);
  if (c.length > 2) out += "." + c.slice(2, 5);
  if (c.length > 5) out += "." + c.slice(5, 8);
  if (c.length > 8) out += "/" + c.slice(8, 12);
  if (c.length > 12) out += "-" + c.slice(12, 14);
  return out;
}

/**
 * Chave pix conforme o tipo: CPF/CNPJ/telefone formatam, e-mail e aleatória vão
 * cruas. O gateway normaliza para dígitos no lookup e na transferência, então a
 * máscara é só leitura — não muda o que é enviado.
 */
export function maskPixKey(type: string, value: string): string {
  if (type === "CPF") return maskCpf(value);
  if (type === "CNPJ") return maskCnpj(value);
  if (type === "PHONE") return maskPhone(value);
  return value;
}
