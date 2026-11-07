import { NextResponse } from "next/server";
import {
  isManualPayment,
  isSurchargeFreePayment,
  paymentAmounts,
} from "@/core/payments/payment.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/charges → the rental's charges (read-only), open ones
 * first by due date, then settled newest first — the same order as the gestão.
 * `amounts` is computed here (multa/juros accrued until today, shortfall of a
 * partial payment) so the SPA never re-implements money rules.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.rentals.getById(id); // 404 if missing

    const charges = await container.billing.listChargesByRental(id);
    const attachments = await container.documents.listByOwnerIds(
      "PAYMENT",
      charges.map((c) => c.id),
    );

    return NextResponse.json({
      items: charges.map((c) => ({
        id: c.id,
        purpose: c.purpose,
        label: c.label,
        method: c.method,
        status: c.status,
        /** "asaas" (gateway) | "manual" (fora do Asaas, sem fatura nem pix). */
        channel: isManualPayment(c) ? "manual" : "asaas",
        amount: c.amount,
        dueDate: c.dueDate,
        referenceDate: c.referenceDate,
        finePercent: c.finePercent,
        interestPercent: c.interestPercent,
        surchargeFree: isSurchargeFreePayment(c),
        paidValue: c.paidValue,
        paidAt: c.paidAt,
        settledByReceipt: c.settledByReceipt,
        amounts: paymentAmounts(c),
        invoiceUrl: c.invoiceUrl,
        pix: c.pix ?? null,
        attachments: attachments
          .filter((d) => d.ownerId === c.id)
          .map((d) => ({
            id: d.id,
            category: d.category ? { id: d.category.id, name: d.category.name } : null,
            fileName: d.filename,
            url: d.url,
          })),
        createdAt: c.createdAt,
      })),
    });
  },
);
