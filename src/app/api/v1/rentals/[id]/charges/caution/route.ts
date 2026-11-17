import { cautionRowsState } from "../../../caution-match";
import { NextResponse } from "next/server";
import { cautionChargeDue, planCautionCharges } from "@/core/rentals/caution-plan";
import { ConflictError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { buildChargeDescription } from "@/lib/charge-description";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtoById } from "@/app/api/v1/charges/charge-dto";
import {
  emitBatch,
  method as readMethod,
  percent,
  readItems,
  readJson,
  remapFailed,
} from "@/app/api/v1/charges/charge-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/charges/caution {method, finePercent?,
 * interestPercent?, items?[{amount, dueDate, label?}]} → 201 {created:
 * [Cobrança], skipped[{index, dueDate}]} (207 PARTIAL). IK. `items` = the
 * preview of GET .../caution-plan with the dates the staff edited; absent →
 * the plan itself. Dedup: a parcel already charged (same due date or, on another
 * day, same amount — cautionRowsEmitted)
 * is `skipped`; all of them → 409 ("já foram emitidas"). No caução configured
 * and no items → 422.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = await readJson(req);
      const rental = await container.rentals.getById(id); // 404
      const method = readMethod(body.method);
      const finePercent = percent(body.finePercent, "finePercent");
      const interestPercent = percent(body.interestPercent, "interestPercent");
      const items =
        body.items !== undefined
          ? readItems(body.items)
          : planCautionCharges(rental).map((i) => ({ ...i, label: i.label as string | null }));
      if (!items.length) {
        throw new ConflictError("Esta locação não tem caução configurada");
      }
      const many = items.length > 1;

      const skipped: { index: number; dueDate: string }[] = [];
      const todo: { index: number; item: (typeof items)[number] }[] = [];
      const { emitted, labels } = await cautionRowsState(id, items);
      for (const [index, item] of items.entries()) {
        if (emitted[index]) skipped.push({ index, dueDate: item.dueDate });
        else todo.push({ index, item });
      }
      if (!todo.length) {
        throw new ConflictError("As cobranças de caução desta locação já foram emitidas");
      }

      const { status, body: out } = await emitBatch(todo, async ({ index, item }) => {
        // Numbered by the plan ("Parcela 2/4", "Entrada"), not the typed text.
        const label = labels[index] ?? (many ? (item.label ?? undefined) : undefined);
        const payment = await container.billing.createCharge({
          rentalId: id,
          customerId: rental.customer.id,
          method,
          amount: item.amount,
          // A data escolhida é a da parcela; domingo/feriado vence no próximo
          // dia útil (como o aluguel) e a data escolhida fica como "referente a".
          dueDate: cautionChargeDue(item.dueDate),
          referenceDate: item.dueDate,
          purpose: "CAUTION",
          label,
          description: buildChargeDescription({
            purpose: "CAUTION",
            vehicle: rental.vehicle,
            code: rental.code,
            installmentLabel: label ?? null,
          }),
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

