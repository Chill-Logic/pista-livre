import type { Document } from "@/core/documents/document.entity";
import { isManualPayment, type Payment } from "@/core/payments/payment.entity";
import { rentalIdOfReference } from "@/core/payments/charge-reference";
import type {
  AsaasChargeRef,
  AsaasInvoiceRef,
} from "@/core/ports/payment-read.port";
import {
  rentalFinancialVisible,
  type Rental,
} from "@/core/rentals/rental.entity";
import { container } from "@/infra/container";
import {
  asaasChargeRow,
  manualChargeRow,
  sortChargeRows,
  type ChargeRowView,
} from "@/lib/charge-view";
import { rentDiscountsFor } from "@/lib/rent-discounts";

export interface CustomerFinance {
  chargeRows: ChargeRowView[];
  /** Only AUTHORIZED invoices (never pending/scheduled or cancelled). */
  authorizedInvoices: AsaasInvoiceRef[];
  docsByPayment: Map<string, Document[]>;
  rentalCodeById: Map<string, string>;
}

/**
 * What the customer sees of their money: every charge billed to them (Asaas
 * read-through merged with our manual ones) and their authorized invoices.
 * One place for the portal home AND `/api/v1/me/*`, so the two never disagree
 * on what the customer may see.
 */
export async function loadCustomerFinance(
  customerId: string,
  rentals: Rental[],
  /**
   * One rental's page: only its charges — ALWAYS visible there (if a charge
   * exists on the rental the customer may see/pay it, even before the caução)
   * — and its invoices, from "Aguardando caução" on.
   */
  scope?: { rentalId: string },
): Promise<CustomerFinance> {
  const rentalCodeById = new Map(rentals.map((r) => [r.id, r.code]));

  // Everything billed/invoiced to this customer (read-through by asaasCustomerId).
  // Best-effort: a provider outage must never break the customer's home.
  let charges: AsaasChargeRef[] = [];
  let invoices: AsaasInvoiceRef[] = [];
  try {
    [charges, invoices] = await Promise.all([
      container.billing.listAsaasChargesForCustomer(customerId),
      container.billing.listInvoicesForCustomer(customerId),
    ]);
  } catch {
    // Asaas indisponível — segue sem as seções financeiras.
  }

  // Divulgação progressiva: cobrança/NF de uma locação só aparecem quando ela já
  // está ≥ "Aguardando caução". Avulsas (sem locação vinculada, ou de locação
  // não listada) seguem visíveis — são emitidas direto pelo staff.
  const financialByRentalId = new Map(
    rentals.map((r) => [r.id, rentalFinancialVisible(r.status)]),
  );
  const financialVisibleFor = (ref: string | null) =>
    !ref || financialByRentalId.get(ref) !== false;
  const chargeVisible = (ref: string | null) =>
    scope ? ref === scope.rentalId : financialVisibleFor(ref);
  const invoiceVisible = (ref: string | null) =>
    financialVisibleFor(ref) && (!scope || ref === scope.rentalId);

  // NOSSAS cobranças do cliente. As manuais (pix direto para a locadora) viram
  // linha própria — o Asaas não as conhece — e aparecem mesmo com o provedor
  // fora do ar; as do gateway dão o id por trás do read-through, que é o que
  // permite mostrar os anexos (comprovante/recibo). Tudo só leitura aqui.
  const localCharges = await container.billing.listChargesForCustomer(
    customerId,
  );
  const localByExternalId = new Map(
    localCharges.flatMap((c) => (c.externalId ? [[c.externalId, c] as const] : [])),
  );
  const [paymentDocs, discounts] = await Promise.all([
    container.documents.listByOwnerIds(
      "PAYMENT",
      localCharges.map((c) => c.id),
    ),
    // Same "faltam" as the gestão: a house discount covers part of it.
    rentDiscountsFor(localCharges),
  ]);
  const discountOf = (p: Payment | undefined) => (p ? discounts.get(p.id) : undefined);
  const docsByPayment = new Map<string, Document[]>();
  for (const doc of paymentDocs) {
    const list = docsByPayment.get(doc.ownerId) ?? [];
    list.push(doc);
    docsByPayment.set(doc.ownerId, list);
  }

  // On the rental's own page its code is redundant on every row.
  const codeOf = (ref: string | null) =>
    scope || !ref ? null : rentalCodeById.get(ref);
  const chargeRows = sortChargeRows([
    ...charges
      .filter((c) => chargeVisible(rentalIdOfReference(c.externalReference)))
      .map((c) =>
        asaasChargeRow(
          c,
          codeOf(rentalIdOfReference(c.externalReference)),
          localByExternalId.get(c.id),
          discountOf(localByExternalId.get(c.id)),
        ),
      ),
    ...localCharges
      .filter((c) => isManualPayment(c) && chargeVisible(c.rentalId))
      .map((c) =>
        manualChargeRow(c, codeOf(c.rentalId), discountOf(c)),
      ),
  ]);

  // O cliente só vê NFs AUTORIZADAS (nunca pendentes/agendadas nem canceladas).
  const authorizedInvoices = invoices.filter(
    (i) => i.status === "AUTHORIZED" && invoiceVisible(i.externalReference),
  );

  return { chargeRows, authorizedInvoices, docsByPayment, rentalCodeById };
}
