import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireNotificationAdmin } from "../notification-dto";

export const OPTIONS = preflight;

/** GET /api/v1/notifications/admin → {types[], roles{ADMIN[], AGENT[]}, digestHour}. ADMIN only. */
export const GET = apiRoute(async (req) => {
  await requireNotificationAdmin(req);
  return NextResponse.json(await container.notifications.adminOverview());
});
