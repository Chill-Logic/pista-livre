import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { whatsappAdmin } from "../whatsapp-admin";

export const OPTIONS = preflight;

/**
 * POST /api/v1/whatsapp/number {logoutPrevious?} → bot. Swaps the bot's number
 * (ban or planned): a new QR pairs the new phone; groups, trigger and token stay.
 * ADMIN only. Audited.
 */
export const POST = apiRoute(async (req) => {
  const { audit } = await whatsappAdmin(req);
  const body = (await readJsonBody(req)) as { logoutPrevious?: unknown };
  const logoutPrevious = body.logoutPrevious === true;
  const bot = await container.whatsapp.newNumber(logoutPrevious);
  await audit("new_number", { logoutPrevious });
  return NextResponse.json(bot);
});
