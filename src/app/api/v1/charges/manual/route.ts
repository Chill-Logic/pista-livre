import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { paymentPurposeLabel } from "@/lib/labels";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtoById } from "../charge-dto";
import { customerAndRental } from "../charge-owner";
import {
  isoDate,
  method as readMethod,
  money,
  optText,
  purpose as readPurpose,
  readJson,
} from "../charge-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/charges/manual {customerId, rentalId?, purpose (padrão RENT),
 * method, amount, dueDate, label?, settled, paidValue?, paidAt?} → 201
 * Cobrança. IK. "Registrar recebimento" FORA do Asaas (pix direto na nossa
 * chave): Asaas not touched. `amount`/`dueDate` = what was owed and when;
 * `settled: true` + `paidValue`/`paidAt` = born RECEIVED (the usual,
 * retroactive case); else PENDING, waiting for a settle. Counts in delinquency
 * like any charge. Receipts: POST /documents ownerType=PAYMENT with the id.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return idempotent(req, staff.id, async () => {
    const body = await readJson(req);
    const { customerId, rental } = await customerAndRental(body);
    const purpose = readPurpose(body.purpose ?? "RENT");
    const amount = money(body.amount, "amount", "Informe quanto o cliente deveria pagar");
    const dueDate = isoDate(body.dueDate, "dueDate", "Informe quando o cliente deveria pagar");
    const settled = body.settled === true;
    const paidValue = settled ? money(body.paidValue, "paidValue", "Informe o valor recebido") : null;
    const paidAt = settled ? isoDate(body.paidAt, "paidAt", "Informe a data do recebimento") : null;
    const note = optText(body.label);

    const payment = await container.billing.createCharge({
      channel: "manual",
      rentalId: rental?.id ?? null,
      customerId,
      method: readMethod(body.method),
      amount,
      dueDate,
      purpose,
      label: note ?? undefined,
      description: note ?? paymentPurposeLabel(purpose),
      paidValue,
      paidAt,
    });
    return NextResponse.json(await chargeDtoById(payment.id), { status: 201 });
  }, apiErrorResponse);
});
