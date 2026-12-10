/**
 * Pix que caiu FORA do gateway para pagar o aluguel da locação, guardado
 * exatamente como chegou (é o que o cliente vê no banco dele). Não diz qual
 * diária paga — isso é a distribuição (`allocateReceipts`).
 */
export interface RentReceipt {
  id: string;
  rentalId: string;
  amount: number;
  /** Dia em que o pix caiu (data de calendário, meia-noite UTC). */
  receivedAt: Date;
  notes: string | null;
  createdByUserId: string | null;
  /** A linha do extrato do banco que este pix é (conciliação); null = lançado à mão. */
  bankKey: string | null;
  createdAt: Date;
}

const CENT = 0.005;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Baixa que a distribuição dá numa cobrança. */
export interface ReceiptSettlement {
  chargeId: string;
  /** Quanto dos pix foi para esta cobrança (pode ser parcial). */
  paid: number;
  /** Dia do pix que terminou de pagar o que ela recebeu. */
  paidAt: Date;
}

/**
 * Distribui os pix pelas cobranças, da MAIS ANTIGA para a frente: cada pix vai
 * enchendo a primeira cobrança que ainda falta, e o que sobra passa para a
 * seguinte. Só a última que recebeu algo pode ficar parcial; o que sobra
 * depois de todas é crédito, que a próxima cobrança gerada consome.
 *
 * Pura: as cobranças vêm já ordenadas por vencimento e os pix por data.
 */
export function allocateReceipts(
  charges: { id: string; amount: number }[],
  receipts: { amount: number; receivedAt: Date }[],
): { settlements: ReceiptSettlement[]; credit: number } {
  const settlements: ReceiptSettlement[] = [];
  let r = 0;
  let left = receipts[0]?.amount ?? 0;

  for (const charge of charges) {
    let need = charge.amount;
    let paidAt: Date | null = null;
    while (need > CENT && r < receipts.length) {
      const take = Math.min(need, left);
      need = round2(need - take);
      left = round2(left - take);
      if (take > 0) paidAt = receipts[r].receivedAt;
      if (left <= CENT) {
        r += 1;
        left = receipts[r]?.amount ?? 0;
      }
    }
    if (!paidAt) break; // acabou o dinheiro: as próximas ficam em aberto
    settlements.push({
      chargeId: charge.id,
      paid: round2(charge.amount - need),
      paidAt,
    });
  }

  let credit = r < receipts.length ? left : 0;
  for (let i = r + 1; i < receipts.length; i += 1) credit += receipts[i].amount;
  return { settlements, credit: round2(credit) };
}
