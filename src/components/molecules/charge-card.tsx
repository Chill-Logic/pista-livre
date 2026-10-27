import type { ReactNode } from "react";

import { AsaasChargePix } from "@/components/molecules/asaas-charge-pix";
import { Badge } from "@/components/atoms/badge";
import { Button } from "@/components/atoms/button";
import { CopyLinkButton } from "@/components/molecules/copy-link-button";
import type {
  ChargeAmounts,
  PaymentStatus,
} from "@/core/payments/payment.entity";
import type { PixQrCode } from "@/core/ports/payment-read.port";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import { paymentStatusLabel } from "@/lib/labels";

const CHARGE_BADGE_VARIANT: Record<
  PaymentStatus,
  "success" | "warning" | "destructive" | "neutral"
> = {
  RECEIVED: "success",
  CONFIRMED: "success",
  OVERDUE: "warning",
  FAILED: "destructive",
  REFUNDED: "neutral",
  PENDING: "neutral",
};

export interface ChargeCardProps {
  /** Headline text after the amount (Asaas description or purpose label). */
  title?: string | null;
  /** Payment method, already localized ("PIX"/"Boleto"/"A definir"). */
  methodLabel: string;
  dueDate: Date | string | null;
  status: PaymentStatus;
  /** Principal / surcharge / headline amount, from `*Amounts` in the domain. */
  amounts: ChargeAmounts;
  /** When paid: preformatted "dd/mm/aaaa hh:mm" (or just the date). */
  paidAtLabel?: string | null;
  /** Extra muted note appended to the method line (e.g. a rental code). */
  meta?: string | null;
  invoiceUrl?: string | null;
  invoiceLabel?: string;
  /**
   * O que fazer com a fatura. No portal o cliente abre a dele ("open"); na
   * gestão copiamos o link para mandar ao cliente ("copy") — abrir a fatura
   * dispara o evento de visualização no Asaas (e a notificação junto), então
   * o staff não deve abri-la em nome do cliente.
   */
  invoiceMode?: "open" | "copy";
  /** Page-specific buttons (edit/delete/link) rendered before the badge. */
  actions?: ReactNode;
  pix?: PixQrCode | null;
  /** Anexos da cobrança (comprovante/recibo), renderizados sob a linha. */
  attachments?: ReactNode;
  /**
   * Como chamar o que veio a mais. Default "de multa/juros"; na diária, que não
   * tem multa/juros, o excedente é adiantamento.
   */
  surchargeLabel?: string;
}

/**
 * The single charge row used across every screen that lists charges (rental,
 * customer, client portal). Centralizes the amount presentation so the two data
 * sources — our Payment rows and the live Asaas read-through — never diverge;
 * each caller maps its item to `ChargeAmounts` and passes page-specific actions.
 */
export function ChargeCard({
  title,
  methodLabel,
  dueDate,
  status,
  amounts,
  paidAtLabel,
  meta,
  invoiceUrl,
  invoiceLabel,
  invoiceMode = "open",
  actions,
  pix,
  attachments,
  surchargeLabel = "de multa/juros",
}: ChargeCardProps) {
  const { amount, principal, surcharge, shortfall, isPaid } = amounts;
  return (
    <li className="p-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">
            {formatCurrency(amount)}
            {title ? ` · ${title}` : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {methodLabel}
            {dueDate ? ` · vence ${formatCalendarDate(new Date(dueDate))}` : ""}
            {meta ? ` · ${meta}` : ""}
          </p>
          {surcharge > 0 ? (
            <p className="text-xs text-muted-foreground">
              {formatCurrency(principal)} + {formatCurrency(surcharge)}{" "}
              {surchargeLabel}
            </p>
          ) : null}
          {shortfall > 0 ? (
            // Liquidada por menos do que devia (ex.: recebido em dinheiro).
            // Sem esta linha o operador vê só o valor recebido e não tem como
            // saber o que o cliente ainda deve.
            <p className="text-xs font-medium text-destructive">
              De {formatCurrency(principal)} · faltam{" "}
              {formatCurrency(shortfall)}
            </p>
          ) : null}
          {isPaid && paidAtLabel ? (
            <p className="text-xs text-muted-foreground">
              Pago em {paidAtLabel}
            </p>
          ) : null}
        </div>
        {actions}
        <Badge variant={CHARGE_BADGE_VARIANT[status]}>
          {paymentStatusLabel(status)}
        </Badge>
        {invoiceUrl ? (
          invoiceMode === "copy" ? (
            <CopyLinkButton
              url={invoiceUrl}
              label={invoiceLabel ?? "Copiar link"}
              size="sm"
            />
          ) : (
            <Button asChild variant="outline" size="sm">
              <a href={invoiceUrl} target="_blank" rel="noopener noreferrer">
                {invoiceLabel ?? "Abrir"}
              </a>
            </Button>
          )
        ) : null}
      </div>
      {attachments}
      {pix ? <AsaasChargePix pix={pix} /> : null}
    </li>
  );
}
