import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toPlanDto } from "../plan-dto";

export const OPTIONS = preflight;

/** GET /api/v1/plans/:id → Plan */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    return NextResponse.json(toPlanDto(await container.plans.getById(id)));
  },
);
