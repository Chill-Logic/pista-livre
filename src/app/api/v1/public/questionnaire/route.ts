import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { guardPublicRate, startSchema, toTouch } from "../public-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/public/questionnaire {name, phone, email?, desiredModelId?,
 * desiredVehicle?, ref?, website?, first?, last?} → 201 {token}. Opens the lead
 * and its questionnaire session: /quero-alugar offers "Responder agora" with
 * it, /questionario goes straight in. `website` is the honeypot: filled = a bot,
 * answered 201 with no token and nothing created.
 */
export const POST = apiRoute(async (req) => {
  const body = startSchema.parse(await req.json().catch(() => ({})));
  if (body.website?.trim()) return NextResponse.json({ token: null }, { status: 201 });
  guardPublicRate(req, "public:start", 6);

  const now = new Date();
  const last = toTouch(body.last);
  last.touchAt = now;
  const first = toTouch(body.first);
  if (!first.touchAt) first.touchAt = now;

  const session = await container.questionnaire.startPublic({
    name: body.name.trim(),
    phone: body.phone.trim(),
    email: body.email?.trim() || null,
    desiredModelId: body.desiredModelId?.trim() || null,
    desiredVehicle: body.desiredVehicle?.trim() || null,
    campaignCode: body.ref?.trim() || null,
    first,
    last,
  });
  return NextResponse.json({ token: session.token }, { status: 201 });
});
