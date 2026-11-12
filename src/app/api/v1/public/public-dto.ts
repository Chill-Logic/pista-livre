import { z } from "zod";
import { container } from "@/infra/container";
import { ApiError } from "@/lib/api-v1";
import { hitRateLimit } from "@/lib/rate-limit";
import { pickLatestMileage } from "@/lib/maintenance-view";
import { planPriceLabel, planTermsLabel } from "@/lib/plan-view";
import type { LeadTouch } from "@/core/crm/lead.entity";
import type { Plan } from "@/core/plans/plan.entity";

/**
 * Public screens of the SPA (app.cliente: /quero-alugar and /questionario):
 * no Bearer, so every route is limited by IP before touching the domain. The
 * browser calls the API directly, so x-forwarded-for is the visitor's own IP.
 */
export function guardPublicRate(req: Request, bucket: string, limit = 20): void {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";
  const rl = hitRateLimit(`${bucket}:${ip}`, { limit, windowMs: 60_000, blockMs: 5 * 60_000 });
  if (!rl.allowed) {
    throw new ApiError("RATE_LIMITED", 429, "Muitas tentativas. Tente novamente em alguns minutos.");
  }
}

export const touchSchema = z
  .object({
    utmSource: z.string().max(200).nullish(),
    utmMedium: z.string().max(200).nullish(),
    utmCampaign: z.string().max(200).nullish(),
    utmTerm: z.string().max(200).nullish(),
    utmContent: z.string().max(200).nullish(),
    referrer: z.string().max(1000).nullish(),
    landing: z.string().max(1000).nullish(),
    touchAt: z.string().max(40).nullish(),
  })
  .partial()
  .nullish();

/** Last-touch from the URL now, first-touch from the visitor's durable cookie. */
export const startSchema = z.object({
  name: z.string(),
  phone: z.string(),
  email: z.string().nullish(),
  desiredModelId: z.string().nullish(),
  desiredVehicle: z.string().max(120).nullish(),
  ref: z.string().max(60).nullish(),
  /** Honeypot: people never see it, bots fill it. */
  website: z.string().nullish(),
  first: touchSchema,
  last: touchSchema,
});

const blank = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

export function toTouch(input: z.infer<typeof touchSchema>): LeadTouch {
  const at = input?.touchAt ? new Date(input.touchAt) : null;
  return {
    utmSource: blank(input?.utmSource),
    utmMedium: blank(input?.utmMedium),
    utmCampaign: blank(input?.utmCampaign),
    utmTerm: blank(input?.utmTerm),
    utmContent: blank(input?.utmContent),
    referrer: blank(input?.referrer),
    landing: blank(input?.landing),
    touchAt: at && !Number.isNaN(at.getTime()) ? at : null,
  };
}

/** Distinct models we have in stock (not the whole catalogue), by name. */
export async function stockModels(): Promise<{ id: string; label: string }[]> {
  const vehicles = await container.vehicles.listAll();
  const seen = new Set<string>();
  const models: { id: string; label: string }[] = [];
  for (const v of vehicles) {
    if (seen.has(v.model.id)) continue;
    seen.add(v.model.id);
    models.push({ id: v.model.id, label: `${v.brand.name} ${v.model.name}` });
  }
  return models.sort((a, b) => a.label.localeCompare(b.label));
}

/** Available units today with the REAL mileage (latest of inspection and maintenance). */
export async function availableFleet(): Promise<{ label: string; mileage: number | null }[]> {
  const vehicles = (await container.vehicles.listAll())
    .filter((v) => v.status === "AVAILABLE")
    .slice(0, 6);
  return Promise.all(
    vehicles.map(async (v) => {
      const [inspection, maintenance] = await Promise.all([
        container.inspections.latestMileageReading(v.id),
        container.maintenances.latestMileageReading(v.id),
      ]);
      return {
        label: `${v.brand.name} ${v.model.name} ${v.year}`,
        mileage: pickLatestMileage(inspection, maintenance),
      };
    }),
  );
}

/** A plan as the customer reads it: price and terms formatted on the server. */
export function planCard(plan: Plan) {
  return {
    id: plan.id,
    name: plan.name,
    description: plan.description,
    price: planPriceLabel(plan),
    terms: planTermsLabel(plan),
    highlights: plan.highlights,
    ownershipAtEnd: plan.ownershipAtEnd,
  };
}
