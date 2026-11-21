import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireNotificationAdmin } from "../../../notification-dto";

export const OPTIONS = preflight;

/** POST /api/v1/notifications/admin/whatsapp/test → a sample notice to the saved group. ADMIN only. */
export const POST = apiRoute(async (req) => {
  await requireNotificationAdmin(req);
  await container.notifications.sendGroupTest();
  return NextResponse.json({ ok: true });
});
