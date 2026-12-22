import { z } from "zod";
import { container } from "@/infra/container";
import { ApiError } from "@/lib/api-v1";
import { hitRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { guardPublicSubmit } from "@/lib/public-guard";
import { pickLatestMileage } from "@/lib/maintenance-view";
import { planPriceLabel, planTermsLabel } from "@/lib/plan-view";
import type { LeadTouch } from "@/core/crm/lead.entity";
import type { ClientSignals } from "@/core/crm/lead-signal.entity";
import type { RequestSignals } from "@/core/crm/lead-signal.service";
import type { Plan } from "@/core/plans/plan.entity";

/**
 * Public screens of the SPA (app.cliente: /quero-alugar and /questionario):
 * no Bearer, so every route is limited by IP before touching the domain (the
 * IP Railway saw — see clientIp; the first X-Forwarded-For hop is forgeable).
 */
export function guardPublicRate(req: Request, bucket: string, limit = 20): void {
  const ip = clientIp(req.headers) ?? "unknown";
  const rl = hitRateLimit(`${bucket}:${ip}`, { limit, windowMs: 60_000, blockMs: 5 * 60_000 });
  if (!rl.allowed) {
    throw new ApiError("RATE_LIMITED", 429, "Muitas tentativas. Tente novamente em alguns minutos.");
  }
}

/**
 * The guard of every public SUBMIT (limits, block list, server/VPN networks,
 * Turnstile — see guardPublicSubmit). Throws the refusal; returns `silent`
 * when the visitor is blocked, so the route answers success and records nothing.
 */
export async function guardSubmit(
  req: Request,
  opts: Parameters<typeof guardPublicSubmit>[1],
): Promise<{ silent: boolean }> {
  const result = await guardPublicSubmit(req.headers, opts);
  if (result.ok) return { silent: false };
  if (result.silent) return { silent: true };
  throw new ApiError(result.code, result.status, result.message);
}

/** The browser id (visitorId) inside the raw `signals` the forms send. */
export function visitorIdOf(raw: unknown): string | null {
  return parseClientSignals(raw)?.visitorId ?? null;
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

const shortText = (max: number) => z.string().max(max).nullish();
const count = z.number().int().min(0).max(1_000_000).nullish();

/**
 * What the browser tells about itself WITHOUT any permission prompt (device,
 * timezone, how the form was filled). Lenient: a bad payload is dropped, never
 * blocks the submission. Sizes are bounded (it's public input).
 */
export const clientSignalsSchema = z
  .object({
    visitorId: shortText(64),
    deviceHash: shortText(128),
    device: z
      .object({
        timezone: shortText(64),
        languages: z.array(z.string().max(20)).max(10).nullish(),
        screen: shortText(20),
        viewport: shortText(20),
        pixelRatio: z.number().min(0).max(10).nullish(),
        cores: count,
        memoryGb: z.number().min(0).max(1024).nullish(),
        touchPoints: count,
        platform: shortText(60),
        model: shortText(80),
        platformVersion: shortText(40),
        mobile: z.boolean().nullish(),
        connection: shortText(20),
        gpu: shortText(160),
        webdriver: z.boolean().nullish(),
      })
      .partial()
      .nullish(),
    behavior: z
      .object({
        fillMs: count,
        firstInteractionMs: count,
        pointerMoves: count,
        touches: count,
        focusChanges: count,
        scrollDepth: z.number().min(0).max(1).nullish(),
        fields: z
          .record(
            z.string().max(40),
            z.object({
              ms: z.number().int().min(0).max(10_000_000),
              keys: z.number().int().min(0).max(100_000),
              pastes: z.number().int().min(0).max(1000),
              autofill: z.boolean(),
              deletes: z.number().int().min(0).max(100_000),
            }),
          )
          .refine((v) => Object.keys(v).length <= 40)
          .nullish(),
      })
      .partial()
      .nullish(),
    visit: z
      .object({ firstVisitAt: shortText(40), visits: count, pagesSeen: count })
      .partial()
      .nullish(),
  })
  .partial();

/** The browser's signals, or null when absent/invalid (never an error). */
export function parseClientSignals(raw: unknown): ClientSignals | null {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = clientSignalsSchema.safeParse(value);
  return parsed.success ? (parsed.data as ClientSignals) : null;
}

/** What the server itself sees of a public request (behind Railway's proxy). */
export function requestSignals(headers: Headers): RequestSignals {
  return {
    ip: clientIp(headers),
    userAgent: headers.get("user-agent"),
    acceptLanguage: headers.get("accept-language"),
  };
}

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
  /** Cloudflare Turnstile token ("não sou robô"), when the challenge is on. */
  turnstileToken: z.string().max(2048).nullish(),
  first: touchSchema,
  last: touchSchema,
  signals: z.unknown().optional(),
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
