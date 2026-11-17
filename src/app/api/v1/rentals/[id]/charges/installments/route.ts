import { NextResponse } from "next/server";
import { ConflictError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { buildChargeDescription } from "@/lib/charge-description";
import { paymentPurposeLabel } from "@/lib/labels";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtoById } from "@/app/api/v1/charges/charge-dto";
import {
  emitBatch,
  method as readMethod,
  optText,
  percent,
  purpose as readPurpose,
  readItems,
  readJson,
  remapFailed,
} from "@/app/api/v1/charges/charge-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/charges/installments {purpose (≠ CAUTION — that's
 * /caution), method, description? (OTHER), finePercent?, interestPercent?,
 * items[{amount, dueDate, label}]} → 201 {created, skipped} (207 PARTIAL). IK.
 * OUR parcelamento: N independent charges (not Asaas native installments);
 * items usually from GET /charges/installment-plan, dates editable. Dedup by
 * (purpose, due date) → `skipped`; all → 409.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = await readJson(req);
      const rental = await container.rentals.getById(id); // 404
      const purpose = readPurpose(body.purpose);
      if (purpose === "CAUTION") {
        throw new ValidationError("Caução usa /charges/caution", {
          purpose: "Caução usa /charges/caution",
        });
      }
      const method = readMethod(body.method);
      const finePercent = percent(body.finePercent, "finePercent");
      const interestPercent = percent(body.interestPercent, "interestPercent");
      const otherText = optText(body.description);
      const items = readItems(body.items).map((it, i, all) => ({
        ...it,
        label: it.label ?? `Parcela ${i + 1}/${all.length}`,
      }));

      const skipped: { index: number; dueDate: string }[] = [];
      const todo: { index: number; item: (typeof items)[number] }[] = [];
      for (const [index, item] of items.entries()) {
        if (await container.billing.hasChargeOn(id, purpose, new Date(item.dueDate))) {
          skipped.push({ index, dueDate: item.dueDate });
        } else {
          todo.push({ index, item });
        }
      }
      if (!todo.length) throw new ConflictError("Essas parcelas já foram emitidas");

      const { status, body: out } = await emitBatch(todo, async ({ item }) => {
        const description =
          purpose === "OTHER"
            ? `${otherText ?? paymentPurposeLabel("OTHER")} — ${item.label}`
            : buildChargeDescription({
                purpose,
                ratePeriod: rental.ratePeriod,
                vehicle: rental.vehicle,
                code: rental.code,
                installmentLabel: item.label,
              });
        const payment = await container.billing.createCharge({
          rentalId: id,
          customerId: rental.customer.id,
          method,
          amount: item.amount,
          dueDate: item.dueDate,
          purpose,
          label: item.label,
          description,
          finePercent,
          interestPercent,
          // Link de pagamento com cartão (juros do pagador): desligado por padrão.
          acceptsCard: body.acceptsCard === true,
          cardInstallments: body.cardInstallments === true,
          cardPassFees: body.cardPassFees !== false,
          cardPassInstallmentFee: body.cardPassInstallmentFee !== false,
          cardPassAnticipation: body.cardPassAnticipation !== false,
        });
        return chargeDtoById(payment.id);
      });
      remapFailed(out, todo);
      return NextResponse.json({ ...out, skipped }, { status });
    }, apiErrorResponse);
  },
);
