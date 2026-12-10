import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ConflictError, isDomainError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { debtDetailDto } from "../../debt-detail";

export const OPTIONS = preflight;

const optString = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;
/** Absent/empty = not sent (the server decides the fee); otherwise the number. */
const optNumber = (v: unknown): number | null =>
  v === undefined || v === null || v === "" ? null : Number(v);

/**
 * POST /api/v1/debts/:id/payments {amount, paidAt, installment?, surcharge?,
 * discount?, barcode?, notes?} → 201 {paymentId, debt (detail)}. IK. A ledger
 * entry — what left the cashier (`amount`), with the part that was
 * fine/interest (`surcharge`, doesn't pay the debt down) and a discount
 * (`discount`, pays down without leaving). Without `surcharge`, paying
 * `installment` with more than it asks makes the excess the fee (server rule,
 * same as the preview). Abating more than what's left → 422 `fields.amount`; debt
 * already settled → 409; boleto (linha digitável/código de barras) already paid
 * in ANY debt → 409 `fields.barcode`. Receipts: POST /documents
 * ownerType=DEBT_PAYMENT with `paymentId`. No gateway is touched.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      await container.debts.getById(id); // 404
      const paidAt = optString(body.paidAt);
      let payment;
      try {
        payment = await container.debts.addPayment(
          {
            debtId: id,
            amount: Number(body.amount),
            surcharge: optNumber(body.surcharge),
            installment: optNumber(body.installment),
            discount: Number(body.discount || 0),
            barcode: optString(body.barcode),
            paidAt: paidAt ? new Date(paidAt) : new Date(NaN),
            notes: optString(body.notes),
          },
          staff.id,
        );
      } catch (error) {
        // The core says these as plain validation; the SPA needs the field/kind.
        if (isDomainError(error) && error.code === "VALIDATION_ERROR") {
          const m = error.message;
          if (m.startsWith("Este boleto já foi pago")) throw new ConflictError(m, { barcode: m });
          if (m.startsWith("Esta dívida já está quitada")) throw new ConflictError(m);
          if (m.startsWith("Falta ")) throw new ValidationError(m, { amount: m });
          if (m.startsWith("A multa/juros")) throw new ValidationError(m, { surcharge: m });
        }
        throw error;
      }
      return NextResponse.json(
        { paymentId: payment.id, debt: await debtDetailDto(id) },
        { status: 201 },
      );
    }, apiErrorResponse);
  },
);
