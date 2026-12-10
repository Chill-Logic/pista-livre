import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readPlanBody, toPlanDto } from "./plan-dto";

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

/**
 * POST /api/v1/plans {name, description?, rate, ratePeriod, durationMonths?
 * (null = no fixed term), renewable?, noFidelity?, ownershipAtEnd?,
 * highlights?[], active? (true), sortOrder? (0)} → 201 + plan. Changing a plan
 * changes what the public questionnaire shows, no deploy.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const plan = await container.plans.create(readPlanBody(body));
  return NextResponse.json(toPlanDto(plan), { status: 201 });
});
