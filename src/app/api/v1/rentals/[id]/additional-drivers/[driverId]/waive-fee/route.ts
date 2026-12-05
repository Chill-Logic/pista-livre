import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { additionalDriversView } from "@/lib/additional-drivers-view";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/additional-drivers/:driverId/waive-fee → a lista.
 * Dispensa a taxa única ainda pendente (não entra em cobrança nenhuma).
 */
export const POST = apiRoute<{ params: Promise<{ id: string; driverId: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id, driverId } = await params;
  await container.additionalDrivers.waiveFee(id, driverId, staff.id);
  return NextResponse.json(await additionalDriversView(id));
});
