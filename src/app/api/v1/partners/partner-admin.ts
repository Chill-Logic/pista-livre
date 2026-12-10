import type { Partner, PartnerContract } from "@/core/partners/partner.entity";
import { fixedTermsView } from "@/core/partners/partner-fixed-terms";
import { prisma } from "@/infra/db/prisma";
import { requireBearerStaff } from "@/lib/api-v1";

/** Partners are managed by the staff (admin and agent). */
export function requirePartnerStaff(req: Request) {
  return requireBearerStaff(req);
}

/** The partner as the gestão shows it (the document in full: staff only). */
export function partnerDto(p: Partner) {
  return {
    id: p.id,
    name: p.name,
    tradeName: p.tradeName,
    documentType: p.documentType,
    document: p.document,
    email: p.email,
    phone: p.phone,
    pixKey: p.pixKey,
    notes: p.notes,
    active: p.active,
    hasAccess: p.hasAccess,
    lastLoginAt: p.lastLoginAt,
    lastSeenAt: p.lastSeenAt,
    createdAt: p.createdAt,
  };
}

export type VehicleBrief = { id: string; plate: string; label: string; status: string };

/** "Honda CG 160 Titan 2024 · ABC1D23" for each vehicle id. */
export async function vehicleBriefs(ids: string[]): Promise<Map<string, VehicleBrief>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.vehicle.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, plate: true, year: true, status: true, model: { select: { name: true, brand: { select: { name: true } } } } },
  });
  return new Map(
    rows.map((v) => [
      v.id,
      { id: v.id, plate: v.plate, status: v.status, label: `${v.model.brand.name} ${v.model.name} ${v.year}` },
    ]),
  );
}

/**
 * A contract with its vehicles described, plus (FIXED payout) the net per
 * vehicle after the company's fee and the maintenance rule in words.
 */
export function contractDto(c: PartnerContract, vehicles: Map<string, VehicleBrief>) {
  return {
    ...c,
    ...fixedTermsView(c),
    vehicles: c.vehicles.map((v) => ({
      id: v.id,
      vehicleId: v.vehicleId,
      plate: vehicles.get(v.vehicleId)?.plate ?? null,
      label: vehicles.get(v.vehicleId)?.label ?? null,
      acquisitionValue: v.acquisitionValue,
      offerRate: v.offerRate,
      offerRatePeriod: v.offerRatePeriod,
      offerWeekly: v.offerWeekly,
      offerMonthly: v.offerMonthly,
      joinedAt: v.joinedAt,
      leftAt: v.leftAt,
    })),
  };
}

export async function contractsDto(contracts: PartnerContract[]) {
  const vehicles = await vehicleBriefs(contracts.flatMap((c) => c.vehicles.map((v) => v.vehicleId)));
  return contracts.map((c) => contractDto(c, vehicles));
}
