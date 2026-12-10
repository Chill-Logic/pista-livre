import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toPaymentCardDto } from "./payment-card-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/payment-cards → [{id, name, lastDigits, label, holderType
 * (COMPANY|USER), holder{id, name}|null, foreignSurchargePercent, active,
 * createdAt, updatedAt}], by name. Any staff.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const cards = await container.paymentCards.list();
  return NextResponse.json(cards.map(toPaymentCardDto));
});

/**
 * POST /api/v1/payment-cards {name, lastDigits? (4 digits), holderType
 * (COMPANY|USER), holderUserId? (required for USER), foreignSurchargePercent?
 * (IOF + spread, %), active?} → 201 + the card. Never the card number.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = await readJsonBody(req);
  const card = await container.paymentCards.create(body);
  return NextResponse.json(toPaymentCardDto(card), { status: 201 });
});
