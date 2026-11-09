import type { Partner, PartnerContract } from "@/core/partners/partner.entity";
import { ForbiddenError } from "@/core/shared/errors";
import { prisma } from "@/infra/db/prisma";
import { requireBearerStaff } from "@/lib/api-v1";

/** Partners are ADMIN only (403 for agents): contracts, shares and documents. */
export async function requirePartnerAdmin(req: Request) {
  const staff = await requireBearerStaff(req);
  if (staff.role !== "ADMIN") throw new ForbiddenError("Só administradores gerenciam parceiros");
  return staff;
}

/** The partner as the gestão shows it (the document in full: admin only). */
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

/** A contract with its motorcycles described. */
export function contractDto(c: PartnerContract, vehicles: Map<string, VehicleBrief>) {
  return {
    ...c,
    vehicles: c.vehicles.map((v) => ({
      id: v.id,
      vehicleId: v.vehicleId,
      plate: vehicles.get(v.vehicleId)?.plate ?? null,
      label: vehicles.get(v.vehicleId)?.label ?? null,
      acquisitionValue: v.acquisitionValue,
      joinedAt: v.joinedAt,
      leftAt: v.leftAt,
    })),
  };
}

export async function contractsDto(contracts: PartnerContract[]) {
  const vehicles = await vehicleBriefs(contracts.flatMap((c) => c.vehicles.map((v) => v.vehicleId)));
  return contracts.map((c) => contractDto(c, vehicles));
}
