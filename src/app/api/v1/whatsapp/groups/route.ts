import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { whatsappAdmin } from "../whatsapp-admin";

export const OPTIONS = preflight;

/** GET /api/v1/whatsapp/groups → {items[{id, subject, size}]}: the groups the number is in. ADMIN only. */
export const GET = apiRoute(async (req) => {
  await whatsappAdmin(req);
  return NextResponse.json({ items: await container.whatsapp.groups() });
});
