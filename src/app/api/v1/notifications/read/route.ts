import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** POST /api/v1/notifications/read {ids?[]} → {unread}. No ids = all of the person's. */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string") : null;
  await container.notifications.markRead(staff.id, ids);
  return NextResponse.json({ unread: await container.notifications.unreadCount(staff.id) });
});
