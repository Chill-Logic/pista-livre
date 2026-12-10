import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireNotificationAdmin } from "../../notification-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/notifications/admin/whatsapp → {settings{groupId, types[],
 * dueSoonMonthlyDays, dueSoonWeeklyDays}, types[catalog]}: which notices also
 * go to a WhatsApp group. PUT {groupId|null, types[], dueSoonMonthlyDays,
 * dueSoonWeeklyDays} saves it. ADMIN only.
 */
export const GET = apiRoute(async (req) => {
  await requireNotificationAdmin(req);
  return NextResponse.json({
    settings: await container.notifications.groupSettings(),
    types: container.notifications.catalog(),
  });
});

export const PUT = apiRoute(async (req) => {
  await requireNotificationAdmin(req);
  const body = await readJsonBody(req);
  return NextResponse.json({ settings: await container.notifications.saveGroupSettings(body) });
});
