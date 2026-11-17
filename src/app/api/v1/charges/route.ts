import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { buildChargeDescription } from "@/lib/charge-description";
import { paymentPurposeLabel } from "@/lib/labels";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtoById } from "./charge-dto";
import {
  emitBatch,
  isoDate,
  method as readMethod,
  money,
  optText,
  percent,
  purpose as readPurpose,
  readItems,
  readJson,
} from "./charge-write";
import { customerAndRental } from "./charge-owner";

export const OPTIONS = preflight;

/**
 * POST /api/v1/charges {customerId, rentalId?, purpose, method, description?,
 * finePercent?, interestPercent?, amount + dueDate | items[{amount, dueDate,
 * label?}]} → 201 {created: [Cobrança]} (207 PARTIAL in a batch). IK.
 * The Financeiro's standalone charge: customer required (Asaas needs one),
 * rental optional (must be the customer's). With a rental and purpose ≠ OTHER
 * the description is the rental's standard one; otherwise the free text (or a
 * generic one). `items` = parcelado, each "— Parcela i/N" via its label.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return idempotent(req, staff.id, async () => {
    const body = await readJson(req);
    const { customerId, rental } = await customerAndRental(body);
    const purpose = readPurpose(body.purpose);
    const method = readMethod(body.method);
    const finePercent = percent(body.finePercent, "finePercent");
    const interestPercent = percent(body.interestPercent, "interestPercent");
    const customText = optText(body.description);
    const standard = purpose !== "OTHER" ? rental : null;
    const describe = (installmentLabel?: string): string => {
      if (standard) {
        return buildChargeDescription({
          purpose,
          ratePeriod: standard.ratePeriod,
          vehicle: standard.vehicle,
          code: standard.code,
          installmentLabel,
        });
      }
      const base = customText ?? (purpose === "OTHER" ? "Cobrança avulsa" : paymentPurposeLabel(purpose));
      return installmentLabel ? `${base} — ${installmentLabel}` : base;
    };

    const items =
      body.items !== undefined
        ? readItems(body.items)
        : [{
            amount: money(body.amount, "amount"),
            dueDate: isoDate(body.dueDate, "dueDate", "Informe o vencimento"),
            label: null,
          }];
    if (body.items !== undefined && body.amount !== undefined) {
      throw new ValidationError("Envie amount+dueDate OU items, não os dois");
    }

    const { status, body: out } = await emitBatch(items, async (item) => {
      const payment = await container.billing.createCharge({
        rentalId: rental?.id ?? null,
        customerId,
        method,
        amount: item.amount,
        dueDate: item.dueDate,
        purpose,
        label: item.label ?? undefined,
        description: describe(item.label ?? undefined),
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
    return NextResponse.json(out, { status });
  }, apiErrorResponse);
});
