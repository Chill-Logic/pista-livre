import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toPlanDto } from "./plan-dto";

export const OPTIONS = preflight;

/** GET /api/v1/plans?active=true|false → { items: [Plan] } in the gestão order (sortOrder). */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const active = new URL(req.url).searchParams.get("active");
  const plans = (await container.plans.listAll()).filter(
    (p) => active == null || String(p.active) === active,
  );
  return NextResponse.json({ items: plans.map(toPlanDto) });
});
