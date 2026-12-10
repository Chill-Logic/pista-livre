import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireNotificationAdmin } from "../../notification-dto";

export const OPTIONS = preflight;

/** PUT /api/v1/notifications/admin/config {digestHour 0–23} → the overview. Hour in Brasília. */
export const PUT = apiRoute(async (req) => {
  await requireNotificationAdmin(req);
  const body = (await readJsonBody(req)) as { digestHour?: unknown };
  await container.notifications.setDigestHour(Number(body.digestHour));
  return NextResponse.json(await container.notifications.adminOverview());
});
