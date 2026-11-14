import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** POST /api/v1/notifications/test → {devices}. A notice to yourself (bell + your devices). */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return NextResponse.json(await container.notifications.sendTest(staff.id));
});
