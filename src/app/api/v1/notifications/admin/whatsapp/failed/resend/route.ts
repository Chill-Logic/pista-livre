import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireNotificationAdmin } from "../../../../notification-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/notifications/admin/whatsapp/failed/resend {key} → {ok}: sends a
 * failed notice again, as written, to the group set now. 422 when it fails
 * again (the reason in the message). ADMIN only.
 */
export const POST = apiRoute(async (req) => {
  await requireNotificationAdmin(req);
  const body = (await readJsonBody(req)) as { key?: unknown };
  if (typeof body.key !== "string" || !body.key) throw new ValidationError("Informe o aviso (key).");
  await container.notifications.resendGroupNotice(body.key);
  return NextResponse.json({ ok: true });
});
