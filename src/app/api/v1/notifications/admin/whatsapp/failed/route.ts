import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireNotificationAdmin } from "../../../notification-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/notifications/admin/whatsapp/failed → {notices[{key, type, title,
 * text, attempts, lastError, failedAt}]}: the notices the WhatsApp group should
 * have got but didn't (newest first). ADMIN only.
 */
export const GET = apiRoute(async (req) => {
  await requireNotificationAdmin(req);
  const notices = await container.notifications.failedGroupNotices();
  return NextResponse.json({
    notices: notices.map((n) => ({
      key: n.key,
      type: n.type,
      title: n.title,
      text: n.text,
      attempts: n.attempts,
      lastError: n.lastError,
      failedAt: n.failedAt.toISOString(),
    })),
  });
});
