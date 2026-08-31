"use server";

import { headers } from "next/headers";
import { container } from "@/infra/container";
import { hitRateLimit } from "@/lib/rate-limit";
import { runAction, type ActionState } from "@/lib/action-result";
import type { LeadTouch } from "@/core/crm/lead.entity";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function touchFrom(fd: FormData, prefix: "first" | "last"): LeadTouch {
  const g = (k: string) => str(fd, `${prefix}${k}`) || null;
  const atRaw = g("TouchAt");
  const at = atRaw ? new Date(atRaw) : null;
  return {
    utmSource: g("UtmSource"),
    utmMedium: g("UtmMedium"),
    utmCampaign: g("UtmCampaign"),
    utmTerm: g("UtmTerm"),
    utmContent: g("UtmContent"),
    referrer: g("Referrer"),
    landing: g("Landing"),
    touchAt: at && !Number.isNaN(at.getTime()) ? at : null,
  };
}

/**
 * Public lead capture (landing /quero-alugar). No auth — rate-limited by IP and
 * honeypot-guarded. Attribution: last-touch from the current URL (hidden fields)
 * and first-touch from a durable cookie captured on the first visit.
 */
export async function createLeadPublicAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  // Honeypot — bots fill this; silently succeed without creating.
  if (str(formData, "website")) return { ok: true };

  const h = await headers();
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  const rl = hitRateLimit(`lead:${ip}`, { limit: 6, windowMs: 60_000, blockMs: 5 * 60_000 });
  if (!rl.allowed) {
    return { error: "Muitas tentativas. Tente novamente em alguns minutos." };
  }

  return runAction(async () => {
    const now = new Date();
    const last = touchFrom(formData, "last");
    last.touchAt = now;
    const first = touchFrom(formData, "first");
    if (!first.touchAt) first.touchAt = now;

    // Resolve the campaign link (ref = code) → id + UTM fallback for last-touch.
    const ref = str(formData, "ref");
    let campaignLinkId: string | null = null;
    if (ref) {
      const link = await container.crm.resolveLink(ref);
      if (link) {
        campaignLinkId = link.id;
        last.utmSource = last.utmSource || link.utmSource;
        last.utmMedium = last.utmMedium || link.utmMedium;
        last.utmCampaign = last.utmCampaign || link.utmCampaign;
      }
    }

    // "outro" é o sentinel do select (o usuário digitou uma sugestão livre).
    const desiredModelId = str(formData, "desiredModelId");

    await container.crm.createLead({
      name: str(formData, "name"),
      phone: str(formData, "phone"),
      email: str(formData, "email") || null,
      desiredModelId: desiredModelId && desiredModelId !== "outro" ? desiredModelId : null,
      desiredVehicle: str(formData, "desiredVehicle") || null,
      campaignLinkId,
      first,
      last,
    });
  });
}
