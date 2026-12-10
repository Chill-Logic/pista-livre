import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { whatsappAdmin } from "./whatsapp-admin";

export const OPTIONS = preflight;

/**
 * GET /api/v1/whatsapp → {configured, linked, bot}. The Livrinho in a WhatsApp
 * group: whether the bridge is set up (Empresa › Integrações), linked to this
 * system, and the bot there (number, state, groups, trigger). ADMIN only.
 */
export const GET = apiRoute(async (req) => {
  await whatsappAdmin(req);
  return NextResponse.json(await container.whatsapp.status());
});

/** PATCH /api/v1/whatsapp {allowedGroupIds?, triggers?, active?, directMessages?} → bot. ADMIN only. Audited. */
export const PATCH = apiRoute(async (req) => {
  const { audit } = await whatsappAdmin(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const bot = await container.whatsapp.updateSettings(body);
  await audit("settings", {
    allowedGroupIds: body.allowedGroupIds, triggers: body.triggers, active: body.active, directMessages: body.directMessages,
  });
  return NextResponse.json(bot);
});
