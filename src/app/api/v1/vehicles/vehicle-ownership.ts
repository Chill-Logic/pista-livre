import { ownershipMismatch } from "@/core/partners/partner.service";
import { ValidationError } from "@/core/shared/errors";
import type { Vehicle } from "@/core/vehicles/vehicle.entity";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";

const idOf = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * Titular and owner on create/edit: an absent field keeps the current value
 * (an older form never wipes them); each partner must exist; and a vehicle in
 * an open partner contract can't contradict it (owner = the partner; title in
 * the company's name for investment, in the partner's for management).
 */
export async function withOwnership<T extends Record<string, unknown>>(
  body: T,
  current?: Vehicle,
): Promise<T & { ownerPartnerId: string | null; titleHolderPartnerId: string | null }> {
  const ownerPartnerId = "ownerPartnerId" in body ? idOf(body.ownerPartnerId) : (current?.owner?.partnerId ?? null);
  const titleHolderPartnerId =
    "titleHolderPartnerId" in body ? idOf(body.titleHolderPartnerId) : (current?.titleHolder?.partnerId ?? null);
  for (const [field, id] of [["ownerPartnerId", ownerPartnerId], ["titleHolderPartnerId", titleHolderPartnerId]] as const) {
    if (id && !(await prisma.partner.findUnique({ where: { id }, select: { id: true } }))) {
      throw new ValidationError("Dados inválidos", { [field]: "Parceiro não encontrado" });
    }
  }
  if (current) {
    const contract = await container.partners.openContractOfVehicle(current.id);
    const mismatch = contract && ownershipMismatch(contract, ownerPartnerId, titleHolderPartnerId);
    if (mismatch) {
      throw new ValidationError(`Este veículo está no contrato ${contract.code}: ${mismatch.charAt(0).toLowerCase()}${mismatch.slice(1)}`, {
        ownerPartnerId: `Está no contrato ${contract.code}`,
      });
    }
  }
  return { ...body, ownerPartnerId, titleHolderPartnerId };
}
