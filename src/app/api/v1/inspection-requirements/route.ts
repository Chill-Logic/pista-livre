import { NextResponse } from "next/server";
import type { InspectionRequirement } from "@/core/inspections/inspection.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

function toRequirementDto(r: InspectionRequirement) {
  return {
    id: r.id,
    key: r.key,
    label: r.label,
    required: r.required,
    position: r.position,
  };
}

/**
 * GET /api/v1/inspection-requirements → { policy{fullEveryDays, kmEveryDays,
 * kmEveryKm, kmOnMaintenance}, types: [{ type{id,name,slug}, photos[], readings[], checks[] }] }.
 * Mileage is built into every inspection (not listed); `readings` are extra
 * readings a type may require.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const [types, policy] = await Promise.all([
    container.vehicleTypes.list(),
    container.inspectionPolicy.get(),
  ]);
  const requirements = await Promise.all(
    types.map((t) => container.inspectionRequirements.listByVehicleType(t.id)),
  );
  const byPosition = (a: InspectionRequirement, b: InspectionRequirement) =>
    a.position - b.position;

  return NextResponse.json({
    policy: {
      fullEveryDays: policy.fullEveryDays,
      kmEveryDays: policy.kmEveryDays,
      kmEveryKm: policy.kmEveryKm,
      kmOnMaintenance: policy.kmOnMaintenance,
    },
    types: types.map((t, i) => {
      const reqs = [...requirements[i]].sort(byPosition);
      return {
        type: { id: t.id, name: t.name, slug: t.slug },
        photos: reqs.filter((r) => r.kind === "PHOTO").map(toRequirementDto),
        readings: reqs.filter((r) => r.kind === "READING").map(toRequirementDto),
        checks: reqs.filter((r) => r.kind === "CHECK").map(toRequirementDto),
      };
    }),
  });
});
