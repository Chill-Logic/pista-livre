import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

type SubscriptionBody = { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };

/** POST /api/v1/notifications/push {endpoint, keys{p256dh, auth}} → 204. This device receives push. */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as SubscriptionBody;
  await container.notifications.subscribe(staff.id, {
    endpoint: String(body.endpoint ?? ""),
    p256dh: String(body.keys?.p256dh ?? ""),
    auth: String(body.keys?.auth ?? ""),
    userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
  });
  return new NextResponse(null, { status: 204 });
});

/** DELETE /api/v1/notifications/push {endpoint} → 204. This device stops receiving push. */
export const DELETE = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as { endpoint?: unknown };
  if (typeof body.endpoint === "string" && body.endpoint) {
    await container.notifications.unsubscribe(body.endpoint);
  }
  return new NextResponse(null, { status: 204 });
});
