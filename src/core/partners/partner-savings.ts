/**
 * Caixinha do parceiro: o dinheiro dele que a gestão separou (por fora, numa
 * conta ou caixinha) para não misturar com o da empresa. Só registro.
 *
 * - Do parceiro no caixa = recebido em nome dele (repasse dos meses, até hoje)
 *   − repasses já pagos.
 * - Guardado = separações − o que os repasses tiraram da caixinha. Cada repasse
 *   sai primeiro da caixinha; o que faltar saiu do caixa geral.
 * - Falta separar = do parceiro no caixa − guardado. Como é sempre total menos
 *   total, depois de separar só aparece a diferença do que entrar depois.
 */

export interface SavingsEntryRecord {
  id: string;
  savedAt: Date;
  amount: number;
  notes: string | null;
  createdAt: Date;
}

export interface SavingsPayoutRecord {
  id: string;
  paidAt: Date;
  amount: number;
  createdAt: Date;
}

export type SavingsMovement =
  | { kind: "SEPARATED"; id: string; date: Date; amount: number; notes: string | null; balance: number }
  | { kind: "PAYOUT"; id: string; date: Date; amount: number; fromBox: number; fromCash: number; balance: number };

export interface PartnerSavings {
  /** Recebido dos locatários em nome do parceiro, até hoje (líquido de despesas). */
  received: number;
  /** Repasses pagos. */
  paid: number;
  /** Do parceiro e ainda com a empresa (received − paid; 0 quando já pagou à frente). */
  owed: number;
  /** Na caixinha agora. */
  saved: number;
  /** O que ainda está misturado no caixa geral. */
  toSave: number;
  /** Caixinha acima do que é do parceiro (estorno, repasse à frente…). */
  overSaved: number;
  /** Total já separado (todas as vezes). */
  totalSeparated: number;
  /** Mais novo primeiro, com o saldo da caixinha depois de cada um. */
  movements: SavingsMovement[];
}

const cents = (n: number) => Math.round(n * 100) / 100;
const CENT = 0.005;

export function partnerSavings(input: {
  received: number;
  paid: number;
  entries: SavingsEntryRecord[];
  payouts: SavingsPayoutRecord[];
}): PartnerSavings {
  // Same day: the separation comes before the payout (separou e pagou).
  const events = [
    ...input.entries.map((e) => ({ order: 0, at: e.savedAt, created: e.createdAt, e, p: null as SavingsPayoutRecord | null })),
    ...input.payouts.map((p) => ({ order: 1, at: p.paidAt, created: p.createdAt, e: null as SavingsEntryRecord | null, p })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime() || a.order - b.order || a.created.getTime() - b.created.getTime());

  let box = 0;
  const movements: SavingsMovement[] = [];
  for (const ev of events) {
    if (ev.e) {
      box = cents(box + ev.e.amount);
      movements.push({ kind: "SEPARATED", id: ev.e.id, date: ev.e.savedAt, amount: ev.e.amount, notes: ev.e.notes, balance: box });
    } else if (ev.p) {
      const fromBox = cents(Math.min(box, ev.p.amount));
      box = cents(box - fromBox);
      movements.push({
        kind: "PAYOUT",
        id: ev.p.id,
        date: ev.p.paidAt,
        amount: ev.p.amount,
        fromBox,
        fromCash: cents(ev.p.amount - fromBox),
        balance: box,
      });
    }
  }

  const owed = Math.max(0, cents(input.received - input.paid));
  const gap = cents(owed - box);
  return {
    received: cents(input.received),
    paid: cents(input.paid),
    owed,
    saved: box,
    toSave: gap > CENT ? gap : 0,
    overSaved: gap < -CENT ? cents(-gap) : 0,
    totalSeparated: cents(input.entries.reduce((s, e) => s + e.amount, 0)),
    movements: movements.reverse(),
  };
}
