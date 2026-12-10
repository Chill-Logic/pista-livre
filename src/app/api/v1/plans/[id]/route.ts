import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readPlanBody, toPlanDto } from "../plan-dto";

export const OPTIONS = preflight;

/** GET /api/v1/plans/:id → Plan */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    return NextResponse.json(toPlanDto(await container.plans.getById(id)));
  },
);

/** PUT /api/v1/plans/:id (same body as POST; replaces) → plan. Rentals keep their own frozen value. */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    return NextResponse.json(toPlanDto(await container.plans.update(id, readPlanBody(body))));
  },
);

/**
 * DELETE /api/v1/plans/:id → 204. Leads that picked it lose the reference
 * (their `interestedPlan` comes back null). To stop offering it but keep the
 * history readable, prefer PUT with `active: false`.
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.plans.delete(id);
    return new Response(null, { status: 204 });
  },
);
