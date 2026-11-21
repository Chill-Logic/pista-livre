import type { CustomerDebtsOverview } from "@/core/customer-debts/customer-debt.service";
import { customerDebtOriginLabel } from "@/lib/labels";

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * The customer's "Débitos do cliente" card, as the AI reads it: the SAME
 * numbers as the screen (the overview's), never re-added. Pure, so it is tested
 * against a known case (Ruan: R$ 1.530 + R$ 1.373,30 + R$ 10 = R$ 2.913,30).
 */
export function customerDebtsView(o: CustomerDebtsOverview) {
  return {
    saldo_devedor_total: o.totalOwed,
    aluguel_em_aberto_de_locacoes_encerradas: o.rentBalances.map((r) => ({
      locacao: r.code,
      encerrada_em: day(r.endDate),
      valor: r.balance,
      como: "calculado pelo extrato da locação (abonos, dias sem cobrança, descontos); pagar na locação diminui sozinho",
    })),
    debitos: o.standings.map((s) => ({
      origem: customerDebtOriginLabel(s.debt.origin),
      descricao: s.debt.description,
      valor_original: s.debt.amount,
      pago_pela_diaria: s.paidFromRent,
      pago_direto: s.paidDirect,
      falta_pagar: s.balance,
      quitado_em: day(s.settledAt),
      data_do_fato: day(s.debt.incurredAt),
      abate_desde: day(s.debt.startsAt),
      observacoes: s.debt.notes,
      ...(o.transferredFrom[s.debt.id] ? { veio_do_saldo_da_locacao: o.transferredFrom[s.debt.id].code } : {}),
    })),
    parte_da_diaria_para_debito_por_semana: o.weeklyShare,
    observacao:
      "Mesmos valores do card Débitos do cliente na ficha. saldo_devedor_total = débitos em aberto + aluguel em aberto das locações encerradas; o aluguel das locações ATIVAS está em situacao_do_aluguel. Não some de novo nem use a soma das cobranças em aberto.",
  };
}
