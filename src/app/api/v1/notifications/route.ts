import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toNotificationDto } from "./notification-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/notifications?limit=30&before=<iso> → {items[], unread}. The
 * person's own bell, newest first; `before` pages back (the oldest createdAt).
 */
export const GET = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit") ?? 30) || 30;
  const beforeParam = url.searchParams.get("before");
  const before = beforeParam && !Number.isNaN(Date.parse(beforeParam)) ? new Date(beforeParam) : null;
  const [items, unread] = await Promise.all([
    container.notifications.list(staff.id, limit, before),
    container.notifications.unreadCount(staff.id),
  ]);
  return NextResponse.json({ items: items.map(toNotificationDto), unread });
});
