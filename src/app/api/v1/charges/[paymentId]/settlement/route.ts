import { NextResponse } from "next/server";
import { isManualPayment } from "@/core/payments/payment.entity";
import { ConflictError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtoById } from "../../charge-dto";
import { isoDate, isPaidStatus, money, readJson } from "../../charge-write";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/charges/:paymentId/settlement {paidValue, paidAt} → charge DTO.
 * "Corrigir recebimento": only a MANUAL charge already paid (date/value typed
 * wrong) — the Asaas one has its settlement there (409). Not paid yet → 409.
 */
export const PUT = apiRoute<{ params: Promise<{ paymentId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { paymentId } = await params;
    const body = await readJson(req);
    const current = await container.billing.getCharge(paymentId); // 404
    if (!isManualPayment(current)) {
      throw new ConflictError("Só dá para corrigir o recebimento de cobrança fora do Asaas");
    }
    if (!isPaidStatus(current.status)) {
      throw new ConflictError("Esta cobrança ainda não foi paga");
    }
    await container.billing.correctSettlement(paymentId, {
      paidValue: money(body.paidValue, "paidValue", "Informe o valor recebido"),
      paidAt: isoDate(body.paidAt, "paidAt", "Informe a data do recebimento"),
    });
    return NextResponse.json(await chargeDtoById(paymentId));
  },
);
