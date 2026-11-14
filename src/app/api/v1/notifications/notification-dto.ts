import type { NotificationRecord } from "@/core/notifications/notification.entity";
import { ForbiddenError } from "@/core/shared/errors";
import { requireBearerStaff } from "@/lib/api-v1";

/** What the bell shows (also the shape of the `notification.created` socket event). */
export function toNotificationDto(n: NotificationRecord) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    url: n.url,
    readAt: n.readAt,
    createdAt: n.createdAt,
  };
}

/** The group layer is the admin's (403 for agents). */
export async function requireNotificationAdmin(req: Request) {
  const staff = await requireBearerStaff(req);
  if (staff.role !== "ADMIN") {
    throw new ForbiddenError("Só administradores definem as notificações dos grupos");
  }
  return staff;
}
