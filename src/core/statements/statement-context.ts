/**
 * O que o sistema já sabe que pode EXPLICAR um lançamento do extrato — para a
 * IA escrever a nossa descrição ("Reembolso referente à manutenção de 12/10 da
 * CG ABC1D23") em vez de o operador garimpar tela por tela. Puro: recebe os
 * registros já lidos e devolve os candidatos de cada linha; quem decide o texto
 * é a pessoa (a IA só propõe e grava depois do "sim").
 */

export type ContextKind =
  | "maintenance"
  | "reimbursement"
  | "expense"
  | "debt_payment"
  | "payment"
  | "rent_receipt";

export interface ContextRecord {
  kind: ContextKind;
  id: string;
  /** Data de calendário do fato (YYYY-MM-DD). */
  date: string;
  /** Valor em módulo. */
  amount: number;
  /** Sentido no extrato: pagamento nosso sai (out), recebimento entra (in). */
  direction: "in" | "out";
  /** Resumo pronto, em português ("Manutenção corretiva · CG 160 · ABC1D23"). */
  text: string;
}

/**
 * Janela, em dias, entre o fato e o lançamento (lançamento − fato). A
 * manutenção costuma ser paga DEPOIS de feita (às vezes semanas, no caso do
 * reembolso que espera o recibo); o resto é pago no dia ou quase.
 */
export const CONTEXT_WINDOWS: Record<ContextKind, { before: number; after: number }> = {
  maintenance: { before: 3, after: 45 },
  reimbursement: { before: 3, after: 3 },
  expense: { before: 5, after: 5 },
  debt_payment: { before: 3, after: 3 },
  payment: { before: 2, after: 2 },
  rent_receipt: { before: 1, after: 1 },
};

/** Maior janela para trás, para quem busca os registros saber o recorte. */
export const CONTEXT_LOOKBACK_DAYS = Math.max(
  ...Object.values(CONTEXT_WINDOWS).map((w) => w.after),
);

const DAY_MS = 86_400_000;
const daysFrom = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) /
      DAY_MS,
  );
const cents = (v: number) => Math.round(Math.abs(v) * 100);

/**
 * Candidatos de UMA linha: mesmo sentido, mesmo valor (centavo a centavo) e o
 * fato dentro da janela do tipo. Do mais próximo no tempo para o mais longe.
 */
export function contextCandidates(
  line: { date: string | null; amount: number },
  records: ContextRecord[],
  limit = 5,
): (ContextRecord & { daysApart: number })[] {
  if (!line.date || line.amount === 0) return [];
  const direction = line.amount > 0 ? "in" : "out";
  return records
    .filter((r) => r.direction === direction && cents(r.amount) === cents(line.amount))
    .map((r) => ({ ...r, daysApart: daysFrom(r.date, line.date as string) }))
    .filter((r) => {
      const w = CONTEXT_WINDOWS[r.kind];
      return r.daysApart >= -w.before && r.daysApart <= w.after;
    })
    .sort((a, b) => Math.abs(a.daysApart) - Math.abs(b.daysApart))
    .slice(0, limit);
}

/**
 * Chave para achar descrições que JÁ escrevemos para lançamentos parecidos: a
 * descrição do banco sem números (a fatura 9532… muda, "Bom Preco Moto Pecas"
 * não), sem acento e sem caixa. Mesma chave = mesma contraparte/natureza.
 */
export function historyKey(originalDescription: string): string {
  return originalDescription
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[0-9]+/g, " ")
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
