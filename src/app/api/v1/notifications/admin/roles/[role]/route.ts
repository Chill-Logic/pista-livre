import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireNotificationAdmin } from "../../../notification-dto";

export const OPTIONS = preflight;

/** PUT /api/v1/notifications/admin/roles/:role {types[]} → the overview. What the group MAY receive. */
export const PUT = apiRoute<{ params: Promise<{ role: string }> }>(async (req, { params }) => {
  await requireNotificationAdmin(req);
  const { role } = await params;
  const body = (await readJsonBody(req)) as { types?: unknown };
  const types = Array.isArray(body.types) ? body.types.filter((t): t is string => typeof t === "string") : [];
  await container.notifications.setRoleTypes(role, types);
  return NextResponse.json(await container.notifications.adminOverview());
});
