import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/notifications/settings → {types[{type, group, title, description,
 * allowed, enabled, push}], pushPublicKey, digestHour, devices}. `allowed` is
 * the admin's group layer; `enabled`/`push` are the person's (on by default).
 */
export const GET = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return NextResponse.json(await container.notifications.mySettings(staff.id, staff.role));
});

/** PUT /api/v1/notifications/settings {types: {<type>: {enabled?, push?}}} → the settings. */
export const PUT = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as { types?: unknown };
  const raw = body.types && typeof body.types === "object" ? (body.types as Record<string, unknown>) : {};
  const types: Record<string, { enabled?: boolean; push?: boolean }> = {};
  for (const [type, value] of Object.entries(raw)) {
    const v = (value ?? {}) as { enabled?: unknown; push?: unknown };
    types[type] = {
      enabled: typeof v.enabled === "boolean" ? v.enabled : undefined,
      push: typeof v.push === "boolean" ? v.push : undefined,
    };
  }
  await container.notifications.setMySettings(staff.id, types);
  return NextResponse.json(await container.notifications.mySettings(staff.id, staff.role));
});
