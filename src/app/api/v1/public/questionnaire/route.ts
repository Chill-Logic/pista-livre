import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { guardSubmit, parseClientSignals, requestSignals, startSchema, toTouch, visitorIdOf } from "../public-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/public/questionnaire {name, phone, email?, desiredModelId?,
 * desiredVehicle?, ref?, website?, first?, last?, signals?} → 201 {token}.
 * `signals` = what the browser tells about itself (see clientSignalsSchema),
 * recorded for the lead's technical sheet; a returning person reuses the lead. Opens the lead
 * and its questionnaire session: /quero-alugar offers "Responder agora" with
 * it, /questionario goes straight in. `website` is the honeypot: filled = a bot,
 * answered 201 with no token and nothing created.
 */
export const POST = apiRoute(async (req) => {
  const body = startSchema.parse(await readJsonBody(req));
  if (body.website?.trim()) return NextResponse.json({ token: null }, { status: 201 });
  const { silent } = await guardSubmit(req, {
    bucket: "public:start",
    kind: "start",
    visitorId: visitorIdOf(body.signals),
    human: true,
    turnstileToken: body.turnstileToken,
  });
  // Blocked by the team: the same answer as the honeypot, nothing created.
  if (silent) return NextResponse.json({ token: null }, { status: 201 });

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
  await container.leadSignals.record(
    session.leadId,
    "LEAD_CREATED",
    "SITE",
    requestSignals(req.headers),
    parseClientSignals(body.signals),
  );
  return NextResponse.json({ token: session.token }, { status: 201 });
});
