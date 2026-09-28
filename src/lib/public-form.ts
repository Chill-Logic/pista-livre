import type { LeadTouch } from "@/core/crm/lead.entity";

/** Campo de texto de um form público, já trimado. */
export function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

/** Lê a atribuição (first/last touch) dos campos escondidos do form público. */
export function readTouch(fd: FormData, prefix: "first" | "last"): LeadTouch {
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
