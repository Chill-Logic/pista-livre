import { NextResponse } from "next/server";
import { mapAsaasStatus } from "@/core/payments/payment.entity";
import { rentalIdOfReference } from "@/core/payments/charge-reference";
import { container } from "@/infra/container";
import { asaasChargeRow } from "@/lib/charge-view";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { rentDiscountsFor } from "@/lib/rent-discounts";

export const OPTIONS = preflight;

const situationAndAmounts = (row: { amounts: unknown; situation: string }) => ({
  amounts: row.amounts,
  situation: row.situation,
});

/**
 * GET /api/v1/customers/:id/asaas-charges → {items[{id (pay_…), description,
 * value, dueDate, status, billingType, invoiceUrl, paidDate, rentalId|null,
 * paymentId|null, amounts, situation}], error}. `situation` = paid | partial
 * | overdue | open, the same rule as every other charge list. Every charge of the customer AT ASAAS
 * (read-through), including the ones created outside the system — what the
 * gestão's customer page lists. `rentalId: null` = not tied to a rental (POST
 * /charges/:id/link ties it); `paymentId` = OUR row behind it (null = Asaas
 * only — the next /finance/sync imports it once linked). `amounts` is the same
 * number the gestão shows. Customer not in Asaas → items []. Asaas down →
 * items [] + `error`.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.customers.getById(id); // 404
    let charges;
    try {
      charges = await container.billing.listAsaasChargesForCustomer(id);
    } catch (e) {
      return NextResponse.json({ items: [], error: (e as Error).message || "Asaas indisponível" });
    }
    const locals = await container.billing.listChargesForCustomer(id);
    const localByExternalId = new Map(
      locals.filter((p) => p.externalId).map((p) => [p.externalId as string, p]),
    );
    const discounts = await rentDiscountsFor(locals);
    return NextResponse.json({
      items: charges.map((c) => {
        const local = localByExternalId.get(c.id) ?? null;
        return {
          id: c.id,
          description: c.description,
          value: c.value,
          dueDate: c.dueDate,
          status: mapAsaasStatus(c.status),
          billingType: c.billingType,
          invoiceUrl: c.invoiceUrl,
          paidDate: c.paidDate,
          rentalId: rentalIdOfReference(c.externalReference),
          paymentId: local?.id ?? null,
          ...situationAndAmounts(asaasChargeRow(c, null, local, local ? discounts.get(local.id) : 0)),
        };
      }),
      error: null,
    });
  },
);
