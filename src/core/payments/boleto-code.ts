/**
 * Leitura do código de barras / linha digitável de um boleto (padrão Febraban).
 *
 * Serve a duas coisas que o operador precisa ANTES de pagar: saber que aquele
 * código é mesmo o do boleto certo (valor e vencimento vêm dentro dele) e saber
 * que ele ainda não foi pago. Nada aqui fala com banco — é leitura pura do
 * número, e por isso pode ser conferida com casos na mão.
 */

/**
 * Título bancário (boleto de banco: financiamento, fornecedor) × arrecadação
 * (convênio/tributo: água, luz, DARF, IPVA). São layouts diferentes; só o
 * primeiro carrega vencimento.
 */
export type BoletoKind = "BANK" | "COLLECTION";

export interface BoletoCode {
  kind: BoletoKind;
  /** Os 44 dígitos do código de barras — a forma canônica, usada p/ deduplicar. */
  barcode: string;
  /** Valor em reais; null quando o código não o carrega (boleto em aberto). */
  amount: number | null;
  /** Vencimento (meia-noite UTC). Só no título bancário. */
  dueDate: Date | null;
  /** Banco emissor (3 dígitos), só no título bancário. */
  bankCode: string | null;
  /**
   * Por que o código é suspeito, quando é. NÃO impede de seguir: a conferência
   * de dígito é nossa e um falso negativo não pode travar um boleto legítimo —
   * quem decide é quem está com o papel na mão.
   */
  warning: string | null;
}

export class InvalidBoletoCodeError extends Error {
  readonly code = "INVALID_BOLETO_CODE";
  readonly httpStatus = 400;
  constructor(message: string) {
    super(message);
    this.name = "InvalidBoletoCodeError";
  }
}

/** Só os dígitos: o operador cola com pontos, espaços e hífens. */
export function onlyDigits(value: string): string {
  return (value ?? "").replace(/\D/g, "");
}

/** Módulo 10 (dígito dos campos da linha digitável e da arrecadação). */
function mod10(block: string): number {
  let sum = 0;
  let weight = 2;
  for (let i = block.length - 1; i >= 0; i--) {
    const product = Number(block[i]) * weight;
    sum += product > 9 ? product - 9 : product;
    weight = weight === 2 ? 1 : 2;
  }
  const remainder = sum % 10;
  return remainder === 0 ? 0 : 10 - remainder;
}

/** Módulo 11 da arrecadação (pesos 2..9; resto 0 ou 1 → 0, resto 10 → 1). */
function mod11Collection(block: string): number {
  let sum = 0;
  let weight = 2;
  for (let i = block.length - 1; i >= 0; i--) {
    sum += Number(block[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const remainder = sum % 11;
  if (remainder === 0 || remainder === 1) return 0;
  if (remainder === 10) return 1;
  return 11 - remainder;
}

/**
 * O "fator de vencimento" é a distância em dias de uma data-base. A base virou
 * em 22/02/2025, quando o contador estourou 9999 e recomeçou em 1000 — um
 * boleto de hoje e um de 2003 podem trazer o MESMO fator. Resolvemos pela
 * plausibilidade: calculamos as duas leituras e ficamos com a que cai perto de
 * hoje, porque boleto que se paga é do presente.
 */
function dueDateFromFactor(factor: number, today: Date): Date | null {
  if (!factor) return null; // 0 = boleto sem vencimento definido
  const DAY = 86_400_000;
  const legacy = new Date(Date.UTC(1997, 9, 7) + factor * DAY);
  const current = new Date(Date.UTC(2025, 1, 22) + (factor - 1000) * DAY);

  // O contador antigo só conseguia expressar datas até 21/02/2025 (fator 9999),
  // e o novo começa em 22/02/2025 — as duas leituras nunca colidem no mesmo dia.
  // Fica a nova quando ela cai perto de hoje; senão, a antiga, desde que esteja
  // no passado (boleto vencido velho existe; boleto que vence em 2045, não).
  const YEARS_5 = 5 * 365 * DAY;
  const near = Math.abs(current.getTime() - today.getTime()) <= YEARS_5;
  if (near) return current;
  if (legacy.getTime() <= today.getTime()) return legacy;
  return current;
}

/** Linha digitável de título bancário (47) → código de barras (44). */
function bankLineToBarcode(line: string): { barcode: string; fieldDvOk: boolean } {
  const bank = line.slice(0, 3);
  const currency = line.slice(3, 4);
  const free1 = line.slice(4, 9);
  const dv1 = Number(line.slice(9, 10));
  const free2 = line.slice(10, 20);
  const dv2 = Number(line.slice(20, 21));
  const free3 = line.slice(21, 31);
  const dv3 = Number(line.slice(31, 32));
  const generalDv = line.slice(32, 33);
  const factorAndValue = line.slice(33, 47);

  const fieldDvOk =
    mod10(bank + currency + free1) === dv1 &&
    mod10(free2) === dv2 &&
    mod10(free3) === dv3;

  return {
    barcode: bank + currency + generalDv + factorAndValue + free1 + free2 + free3,
    fieldDvOk,
  };
}

/** Linha digitável de arrecadação (48) → código de barras (44). */
function collectionLineToBarcode(line: string): { barcode: string; fieldDvOk: boolean } {
  // Quatro blocos de 12: 11 dígitos + 1 DV cada.
  const blocks = [0, 12, 24, 36].map((at) => line.slice(at, at + 12));
  const barcode = blocks.map((b) => b.slice(0, 11)).join("");
  // O tipo de DV dos blocos vem do 3º dígito (identificação de valor).
  const useMod10 = barcode[2] === "6" || barcode[2] === "7";
  const fieldDvOk = blocks.every((b) => {
    const body = b.slice(0, 11);
    const dv = Number(b.slice(11, 12));
    return (useMod10 ? mod10(body) : mod11Collection(body)) === dv;
  });
  return { barcode, fieldDvOk };
}

/**
 * Lê o que o operador colou. Aceita linha digitável (47 ou 48 dígitos) e código
 * de barras (44), com ou sem pontuação.
 *
 * Erro só para o que não dá para interpretar (tamanho errado). Dígito que não
 * fecha vira AVISO: a conferência é nossa, e barrar um boleto legítimo por um
 * detalhe de implementação seria pior do que deixar passar com o alerta.
 */
export function parseBoletoCode(
  input: string,
  today: Date = new Date(),
): BoletoCode {
  const digits = onlyDigits(input);
  if (!digits) throw new InvalidBoletoCodeError("Cole o código do boleto.");

  if (digits.length === 48 || (digits.length === 44 && digits[0] === "8")) {
    return parseCollection(digits);
  }
  if (digits.length === 47 || digits.length === 44) {
    return parseBank(digits, today);
  }
  throw new InvalidBoletoCodeError(
    `O código tem ${digits.length} dígitos — um boleto tem 47 (ou 48, de convênio/tributo) na linha digitável, ou 44 no código de barras.`,
  );
}

function parseBank(digits: string, today: Date): BoletoCode {
  let barcode = digits;
  let fieldDvOk = true;
  if (digits.length === 47) {
    const converted = bankLineToBarcode(digits);
    barcode = converted.barcode;
    fieldDvOk = converted.fieldDvOk;
  }

  // O DV GERAL (posição 5) não é conferido: a variante de módulo 11 usada nele
  // não dá para cravar sem um boleto real em mãos, e um aviso que dispara em
  // código válido ensina a ignorar aviso. Quem recusa código inválido de
  // verdade é o banco, na hora de pagar. Os DVs de CAMPO (módulo 10), esses
  // sim, são conferidos — e foram checados contra uma linha digitável real.
  const factor = Number(barcode.slice(5, 9));
  const cents = Number(barcode.slice(9, 19));

  return {
    kind: "BANK",
    barcode,
    amount: cents > 0 ? cents / 100 : null,
    dueDate: dueDateFromFactor(factor, today),
    bankCode: barcode.slice(0, 3),
    warning: fieldDvOk
      ? null
      : "Os dígitos verificadores da linha digitável não fecham — confira se o código foi copiado inteiro.",
  };
}

function parseCollection(digits: string): BoletoCode {
  let barcode = digits;
  let fieldDvOk = true;
  if (digits.length === 48) {
    const converted = collectionLineToBarcode(digits);
    barcode = converted.barcode;
    fieldDvOk = converted.fieldDvOk;
  }
  const cents = Number(barcode.slice(4, 15));
  return {
    kind: "COLLECTION",
    barcode,
    // Arrecadação com "valor efetivo" zerado é conta sem valor no código.
    amount: cents > 0 ? cents / 100 : null,
    // Convênio/tributo não carrega vencimento no código.
    dueDate: null,
    bankCode: null,
    warning: fieldDvOk
      ? null
      : "Os dígitos verificadores não fecham — confira se o código foi copiado inteiro.",
  };
}
