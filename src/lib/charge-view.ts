import {
  asaasChargeAmounts,
  mapAsaasStatus,
  paymentAmounts,
  type ChargeAmounts,
  type Payment,
  type PaymentStatus,
} from "@/core/payments/payment.entity";
import { isPaymentOpen } from "@/core/payments/overdue";
import type {
  AsaasChargeRef,
} from "@/core/ports/payment-read.port";
import { chargeSituation, pixView, type ChargeSituation, type PixView } from "@/core/payments/charge-situation";
import { formatCalendarDate } from "./format";
import { paymentMethodLabel, paymentPurposeLabel } from "./labels";

/**
 * Uma linha de cobrança normalizada a partir de QUALQUER das duas fontes: o
 * read-through do Asaas e as nossas cobranças manuais (pagas direto no nosso
 * pix, que o Asaas nunca viu). As telas que listam cobranças de um cliente
 * mostram as duas numa lista só — normalizar aqui é o que impede a ficha, o
 * portal e a locação de divergirem na apresentação.
 */
export interface ChargeRowView {
  key: string;
  title: string | null;
  methodLabel: string;
  dueDate: Date | string | null;
  status: PaymentStatus;
  amounts: ChargeAmounts;
  /** paid | partial | overdue | open — the one rule (`chargeSituation`). */
  situation: ChargeSituation;
  paidAtLabel: string | null;
  /** Settlement date (calendar), from the provider or from our row. */
  paidAt: Date | string | null;
  meta: string | null;
  invoiceUrl: string | null;
  pix: PixView | null;
  open: boolean;
  /** Vencimento em ms — só para ordenar. */
  dueTime: number;
  /**
   * A NOSSA linha por trás desta cobrança, quando existe: a manual (que só
   * existe aqui) ou o elo fino de uma cobrança do Asaas. É o que dá id para
   * anexo e baixa — uma cobrança criada direto no painel do Asaas não tem.
   */
  payment: Payment | null;
  /** Cobrança do Asaas sem locação vinculada: a gestão pode vinculá-la. */
  linkableChargeId: string | null;
}

const isOpenStatus = (s: PaymentStatus) => isPaymentOpen({ status: s });

/**
 * The amount a charge row shows. With OUR row behind it, the same number the
 * rental's screen shows (`paymentAmounts`: the fine/interest we sent at
 * creation, 10%/1% by default) — the live Asaas ref often comes without them,
 * and the portal showed R$ 650 for a charge the gestão showed as R$ 730,16
 * (owner's decision, 2026-11-08: the gestão's number on both sides). Falls back
 * to the provider's numbers when there's no local row, or when it lags behind
 * the provider on paid/open (missed webhook) — then Asaas is the fresher truth.
 */
function rowAmounts(
  c: AsaasChargeRef,
  status: PaymentStatus,
  local: Payment | null | undefined,
  discount: number,
): ChargeAmounts {
  if (local && isOpenStatus(local.status) === isOpenStatus(status)) {
    return paymentAmounts(local, new Date(), discount);
  }
  return asaasChargeAmounts(c);
}

export function asaasChargeRow(
  c: AsaasChargeRef,
  rentalCode?: string | null,
  local?: Payment | null,
  /** House discount covering a shortfall of `local` (`rentDiscountsFor`). */
  discount = 0,
): ChargeRowView {
  const status = mapAsaasStatus(c.status);
  const amounts = rowAmounts(c, status, local, discount);
  return {
    key: c.id,
    title: c.description,
    methodLabel:
      // Nosso PIX nasce como boleto no Asaas (o boleto traz o Pix): para nós é PIX.
      local?.method === "PIX" && c.billingType === "BOLETO"
        ? paymentMethodLabel("PIX")
        : c.billingType && c.billingType !== "UNDEFINED"
          ? paymentMethodLabel(c.billingType)
          : "A definir",
    dueDate: c.dueDate,
    status,
    amounts,
    situation: chargeSituation({ amounts, status, dueDate: c.dueDate }),
    paidAtLabel: c.paidDate ? formatCalendarDate(new Date(c.paidDate)) : null,
    paidAt: c.paidDate ?? local?.paidAt ?? null,
    meta: rentalCode ?? null,
    invoiceUrl: c.invoiceUrl,
    pix: pixView(c.pix),
    open: isOpenStatus(status),
    dueTime: c.dueDate ? Date.parse(c.dueDate) : 0,
    payment: local ?? null,
    linkableChargeId: rentalCode ? null : c.id,
  };
}

export function manualChargeRow(
  p: Payment,
  rentalCode?: string | null,
  discount = 0,
): ChargeRowView {
  const amounts = paymentAmounts(p, new Date(), discount);
  return {
    key: p.id,
    // A observação do staff ("pix na conta C6") é o rótulo mais útil; sem ela,
    // a finalidade.
    title: p.label ?? paymentPurposeLabel(p.purpose),
    methodLabel: paymentMethodLabel(p.method),
    dueDate: p.dueDate,
    status: p.status,
    amounts,
    situation: chargeSituation({ amounts, status: p.status, dueDate: p.dueDate }),
    paidAtLabel: p.paidAt ? formatCalendarDate(p.paidAt) : null,
    paidAt: p.paidAt,
    // Deixa explícito que o dinheiro não passou pelo Asaas — não há fatura,
    // pix a pagar nem lançamento no extrato de lá.
    meta: ["Fora do Asaas", rentalCode].filter(Boolean).join(" · "),
    invoiceUrl: null,
    pix: null,
    open: isOpenStatus(p.status),
    dueTime: p.dueDate ? p.dueDate.getTime() : 0,
    payment: p,
    linkableChargeId: null,
  };
}

/**
 * Em aberto primeiro (a mais vencida no topo), liquidadas depois (a mais
 * recente primeiro): a próxima cobrança a pagar fica sempre visível.
 */
export function sortChargeRows(rows: ChargeRowView[]): ChargeRowView[] {
  return [...rows].sort((a, b) => {
    if (a.open !== b.open) return a.open ? -1 : 1;
    return a.open ? a.dueTime - b.dueTime : b.dueTime - a.dueTime;
  });
}
