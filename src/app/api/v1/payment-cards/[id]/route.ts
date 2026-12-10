import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toPaymentCardDto } from "../payment-card-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/** PUT /api/v1/payment-cards/:id (same body as POST) → the card. */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const body = await readJsonBody(req);
  return NextResponse.json(toPaymentCardDto(await container.paymentCards.update(id, body)));
});

/** DELETE /api/v1/payment-cards/:id → 204; 409 when a cost or expense uses it (inactivate). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.paymentCards.delete(id);
  return new Response(null, { status: 204 });
});
