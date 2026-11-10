import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { planPriceLabel, planTermsLabel } from "@/lib/plan-view";
import { guardPublicRate } from "../public-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/public/plans → {items[{id, name, description, rate, ratePeriod,
 * durationMonths, renewable, noFidelity, ownershipAtEnd, highlights, price,
 * terms}]}: ACTIVE plans, in their order (price and terms formatted here).
 */
export const GET = apiRoute(async (req) => {
  guardPublicRate(req, "public:plans", 120);
  const plans = await container.plans.listActive();
  const res = NextResponse.json({
    items: plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      description: plan.description,
      rate: plan.rate,
      ratePeriod: plan.ratePeriod,
      durationMonths: plan.durationMonths,
      renewable: plan.renewable,
      noFidelity: plan.noFidelity,
      ownershipAtEnd: plan.ownershipAtEnd,
      highlights: plan.highlights,
      price: planPriceLabel(plan),
      terms: planTermsLabel(plan),
    })),
  });
  res.headers.set("Cache-Control", "public, max-age=60");
  return res;
});
