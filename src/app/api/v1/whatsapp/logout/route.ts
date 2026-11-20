import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { whatsappAdmin } from "../whatsapp-admin";

export const OPTIONS = preflight;

/** POST /api/v1/whatsapp/logout → {ok}. Unpairs the number (a new QR pairs it again). ADMIN only. Audited. */
export const POST = apiRoute(async (req) => {
  const { audit } = await whatsappAdmin(req);
  await container.whatsapp.logout();
  await audit("logout");
  return NextResponse.json({ ok: true });
});
