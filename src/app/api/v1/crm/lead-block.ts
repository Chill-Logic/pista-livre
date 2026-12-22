import type { LeadSignal } from "@/core/crm/lead-signal.entity";
import type { PublicBlock } from "@/core/crm/public-block.entity";

/**
 * Leads tied to this one by the NETWORK trail only (same browser id, same
 * device, same IP) — never by phone/e-mail: typing someone's phone links a
 * real person, and blocking them would lock a real customer out.
 */
export function networkLinkedLeadIds(leadId: string, allSignals: LeadSignal[]): string[] {
  const own = allSignals.filter((s) => s.leadId === leadId);
  const keys = new Set(own.flatMap((s) => [s.visitorId, s.deviceHash]).filter((k): k is string => !!k));
  const ips = new Set(own.map((s) => s.ip).filter((ip): ip is string => !!ip));
  const linked = new Set<string>();
  for (const s of allSignals) {
    if (s.leadId === leadId) continue;
    const sameDevice = (s.visitorId && keys.has(s.visitorId)) || (s.deviceHash && keys.has(s.deviceHash));
    if (sameDevice || (s.ip && ips.has(s.ip))) linked.add(s.leadId);
  }
  return [...linked];
}

export function toPublicBlockDto(b: PublicBlock) {
  return {
    id: b.id,
    kind: b.kind,
    kindLabel: b.kind === "IP" ? "Internet (IP)" : "Navegador",
    value: b.value,
    reason: b.reason,
    sourceLeadId: b.sourceLeadId,
    expiresAt: b.expiresAt,
    createdAt: b.createdAt,
  };
}
