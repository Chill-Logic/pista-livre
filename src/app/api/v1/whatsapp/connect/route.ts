import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { whatsappAdmin } from "../whatsapp-admin";

export const OPTIONS = preflight;

/**
 * POST /api/v1/whatsapp/connect → status. Issues a new token for the bot's
 * service app (created the first time) and hands it to the bridge with this
 * system's address. Also replaces a leaked token. ADMIN only. Audited.
 */
export const POST = apiRoute(async (req) => {
  const { audit } = await whatsappAdmin(req);
  const status = await container.whatsapp.connect();
  await audit("connect");
  return NextResponse.json(status);
});
