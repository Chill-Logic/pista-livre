import type { LeadQualityLevel } from "./lead-quality";

/**
 * Why a lead counts as SUSPECT for what it brought in through a public form
 * (the customer it created and the files it sent), or null. Three signals,
 * strongest first: the team blocked it on the site, the team discarded it as
 * invalid, or its quality score says "Suspeito".
 */
export function suspectLeadReason(
  lead: { lostReasons: string[] },
  level: LeadQualityLevel | null | undefined,
  blockedOnSite: boolean,
): string | null {
  if (blockedOnSite) return "Lead bloqueado no site";
  if (lead.lostReasons.includes("INVALID")) return "Lead descartado como inválido";
  if (level === "SUSPECT") return "Lead com nota de suspeito";
  return null;
}

/**
 * Did the public form CREATE this customer (vs. reusing one that already
 * existed because the CPF typed was a customer's)? Created within the
 * session's lifetime = created by it. Only a created one is marked suspect; a
 * reused one is a real person whose CPF was typed — only the files sent in
 * that session go to quarantine.
 */
export function createdBySession(
  customerCreatedAt: Date,
  session: { createdAt: Date; submittedAt: Date | null },
): boolean {
  const end = (session.submittedAt ?? new Date()).getTime() + 2 * 60_000;
  return customerCreatedAt.getTime() >= session.createdAt.getTime() - 60_000 && customerCreatedAt.getTime() <= end;
}
