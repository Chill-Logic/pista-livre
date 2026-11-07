import type { Document } from "@/core/documents/document.entity";
import { isManualPayment } from "@/core/payments/payment.entity";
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
  const paymentDocs = await container.documents.listByOwnerIds(
    "PAYMENT",
    localCharges.map((c) => c.id),
  );
  const docsByPayment = new Map<string, Document[]>();
  for (const doc of paymentDocs) {
    const list = docsByPayment.get(doc.ownerId) ?? [];
    list.push(doc);
    docsByPayment.set(doc.ownerId, list);
  }

  const chargeRows = sortChargeRows([
    ...charges
      .filter((c) => financialVisibleFor(c.externalReference))
      .map((c) =>
        asaasChargeRow(
          c,
          c.externalReference ? rentalCodeById.get(c.externalReference) : null,
          localByExternalId.get(c.id),
        ),
      ),
    ...localCharges
      .filter((c) => isManualPayment(c) && financialVisibleFor(c.rentalId))
      .map((c) =>
        manualChargeRow(c, c.rentalId ? rentalCodeById.get(c.rentalId) : null),
      ),
  ]);

  // O cliente só vê NFs AUTORIZADAS (nunca pendentes/agendadas nem canceladas).
  const authorizedInvoices = invoices.filter(
    (i) => i.status === "AUTHORIZED" && financialVisibleFor(i.externalReference),
  );

  return { chargeRows, authorizedInvoices, docsByPayment, rentalCodeById };
}
