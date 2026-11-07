import type { Plan } from "@/core/plans/plan.entity";

/** A commercial plan (the offer, not the contract — the Rental freezes its own value). */
export function toPlanDto(p: Plan) {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    description: p.description,
    rate: p.rate,
    ratePeriod: p.ratePeriod,
    durationMonths: p.durationMonths,
    renewable: p.renewable,
    noFidelity: p.noFidelity,
    ownershipAtEnd: p.ownershipAtEnd,
    highlights: p.highlights,
    active: p.active,
    sortOrder: p.sortOrder,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}
