import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { whatsappAdmin } from "../whatsapp-admin";

export const OPTIONS = preflight;

/** GET /api/v1/whatsapp/qr → {connected, phone, qr}. The QR expires in ~40 s: poll. ADMIN only. */
export const GET = apiRoute(async (req) => {
  await whatsappAdmin(req);
  return NextResponse.json(await container.whatsapp.qr());
});
