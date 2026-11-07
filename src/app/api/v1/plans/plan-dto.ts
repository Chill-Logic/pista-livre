import type { PlanInput } from "@/core/plans/plan.dto";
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

/** JSON body → the core input; blank highlights are dropped (the form's empty rows). */
export function readPlanBody(body: Record<string, unknown>): PlanInput {
  const bool = (k: string, fallback: boolean) =>
    typeof body[k] === "boolean" ? (body[k] as boolean) : fallback;
  return {
    name: body.name == null ? "" : String(body.name),
    description: body.description == null ? undefined : String(body.description),
    rate: body.rate as number,
    ratePeriod: body.ratePeriod as never,
    durationMonths: (body.durationMonths ?? null) as number | null,
    renewable: bool("renewable", false),
    noFidelity: bool("noFidelity", false),
    ownershipAtEnd: bool("ownershipAtEnd", false),
    highlights: Array.isArray(body.highlights)
      ? body.highlights.map(String).filter((h) => h.trim())
      : [],
    active: bool("active", true),
    sortOrder: (body.sortOrder ?? 0) as number,
  };
}
