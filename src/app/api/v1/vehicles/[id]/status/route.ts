import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toVehicleDto } from "../../vehicle-dto";

export const OPTIONS = preflight;

/**
 * PATCH /api/v1/vehicles/:id/status {status} → the vehicle. Transition rules
 * live in the domain (illegal transition → 422).
 */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = await readJsonBody<never>(req); // the service validates it (zod)
    const vehicle = await container.vehicles.changeStatus(id, body);
    return NextResponse.json(toVehicleDto(vehicle));
  },
);
