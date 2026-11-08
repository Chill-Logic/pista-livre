import { NextResponse } from "next/server";
import { ConflictError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtoById } from "../../charge-dto";
import { isoDate, isPaidStatus, money, readJson } from "../../charge-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/charges/:paymentId/settle {paidValue, paidAt, notifyCustomer?}
 * → charge DTO. Idempotency-Key. "Dar baixa": the pix that fell outside the
 * gateway. An Asaas charge is propagated as "recebida em dinheiro" there (else
 * it would keep billing the customer); original amount/due date stay — the
 * difference is what measures delay/shortfall. Already paid → 409. Receipt:
 * POST /documents ownerType=PAYMENT.
 */
export const POST = apiRoute<{ params: Promise<{ paymentId: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { paymentId } = await params;
    return idempotent(req, staff.id, async () => {
      const body = await readJson(req);
      const current = await container.billing.getCharge(paymentId); // 404
      if (isPaidStatus(current.status)) {
        throw new ConflictError("Esta cobrança já está liquidada");
      }
      await container.billing.settleCharge(paymentId, {
        paidValue: money(body.paidValue, "paidValue", "Informe o valor recebido"),
        paidAt: isoDate(body.paidAt, "paidAt", "Informe a data do recebimento"),
        notifyCustomer: body.notifyCustomer === true,
      });
      return NextResponse.json(await chargeDtoById(paymentId));
    }, apiErrorResponse);
  },
);
