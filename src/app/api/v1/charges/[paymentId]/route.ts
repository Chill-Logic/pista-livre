import { NextResponse } from "next/server";
import { isManualPayment } from "@/core/payments/payment.entity";
import { ConflictError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtoById } from "../charge-dto";
import { isoDate, isPaidStatus, money, readJson } from "../charge-write";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ paymentId: string }> };

/** GET /api/v1/charges/:paymentId → charge DTO (fresh status + pix while open). */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { paymentId } = await params;
  return NextResponse.json(await chargeDtoById(paymentId));
});

/**
 * PUT /api/v1/charges/:paymentId {amount, dueDate} → charge DTO. On both sides
 * (Asaas + ours; manual = ours only). Paid → 409 (value/due date lock once
 * paid; attachments stay free). Asaas refusing → 502 PROVIDER_ERROR.
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { paymentId } = await params;
  const body = await readJson(req);
  const current = await container.billing.getCharge(paymentId); // 404
  if (isPaidStatus(current.status)) {
    throw new ConflictError("Cobrança já paga — valor e vencimento não mudam mais");
  }
  await container.billing.updateCharge(paymentId, {
    amount: money(body.amount, "amount"),
    dueDate: isoDate(body.dueDate, "dueDate", "Informe o vencimento"),
  });
  return NextResponse.json(await chargeDtoById(paymentId));
});

/**
 * DELETE /api/v1/charges/:paymentId → 204, on both sides + its attachments.
 * Same rule as the gestão: a PAID charge only goes if it's manual (ours, no
 * gateway); a paid Asaas one → 409 (the payment lives there, the sync would
 * bring it back).
 */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { paymentId } = await params;
  const current = await container.billing.getCharge(paymentId); // 404
  if (isPaidStatus(current.status) && !isManualPayment(current)) {
    throw new ConflictError("Não é possível excluir cobrança já paga");
  }
  await container.billing.deleteCharge(paymentId);
  await container.documents.deleteByOwner("PAYMENT", paymentId);
  return new Response(null, { status: 204 });
});
