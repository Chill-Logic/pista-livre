import { createdBySession, suspectLeadReason } from "@/core/crm/lead-suspicion";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";

export interface SuspicionSweepResult {
  suspectLeads: number;
  customersMarked: number;
  filesQuarantined: number;
}

/**
 * Follows every SUSPECT lead (blocked on the site, discarded as invalid or
 * scored "Suspeito") to what it brought in through the public forms:
 *
 * - the customer the questionnaire/pre-registration CREATED (and that has no
 *   rental) is marked suspect, and every file it uploaded goes to quarantine;
 * - when the CPF typed was an existing customer's, that customer is NOT
 *   marked (it is a real person) — only the files sent in that session are.
 *
 * Idempotent: runs after a public registration, after the team blocks or
 * discards a lead, and every 30 minutes (the score changes as leads arrive).
 * Trusted customers (trustedAt) and released files (quarantineReleasedAt) are
 * never touched again: the team's call wins.
 */
export async function runSuspicionSweep(now = new Date()): Promise<SuspicionSweepResult> {
  const [leads, signals, blocks] = await Promise.all([
    container.crm.listLeads(),
    container.leadSignals.list(),
    container.publicBlocks.listActive(now),
  ]);
  const quality = await container.leadSignals.assess(leads, signals);
  const blockedKeys = new Set(blocks.map((b) => `${b.kind}:${b.value}`));
  const blockedLeads = new Set(
    signals
      .filter(
        (s) =>
          (s.ip && blockedKeys.has(`IP:${s.ip}`)) ||
          (s.visitorId && blockedKeys.has(`VISITOR:${s.visitorId}`)),
      )
      .map((s) => s.leadId),
  );

  const reasons = new Map<string, string>();
  for (const lead of leads) {
    const reason = suspectLeadReason(lead, quality.get(lead.id)?.level, blockedLeads.has(lead.id));
    if (reason) reasons.set(lead.id, reason);
  }
  const result: SuspicionSweepResult = { suspectLeads: reasons.size, customersMarked: 0, filesQuarantined: 0 };
  if (!reasons.size) return result;

  const sessions = await prisma.questionnaireSession.findMany({
    where: { leadId: { in: [...reasons.keys()] }, customerId: { not: null } },
    select: { leadId: true, customerId: true, createdAt: true, submittedAt: true },
  });

  for (const session of sessions) {
    const customerId = session.customerId!;
    const reason = reasons.get(session.leadId!)!;
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { createdAt: true, trustedAt: true, suspectAt: true, _count: { select: { rentals: true } } },
    });
    if (!customer || customer.trustedAt) continue;

    const created = createdBySession(customer.createdAt, session);
    const fileWhere = {
      ownerType: "CUSTOMER" as const,
      ownerId: customerId,
      uploadedByCustomerId: customerId,
      quarantinedAt: null,
      quarantineReleasedAt: null,
      // A reused (real) customer: only what this session sent.
      ...(created
        ? {}
        : {
            createdAt: {
              gte: session.createdAt,
              lte: new Date((session.submittedAt ?? now).getTime() + 2 * 60_000),
            },
          }),
    };

    if (created && customer._count.rentals === 0 && !customer.suspectAt) {
      await prisma.customer.update({
        where: { id: customerId },
        data: { suspectAt: now, suspectReason: reason, suspectLeadId: session.leadId },
      });
      result.customersMarked++;
    }
    // A created customer that already got a rental was vetted by the team.
    if (created && customer._count.rentals > 0) continue;

    const { count } = await prisma.document.updateMany({
      where: fileWhere,
      data: { quarantinedAt: now, quarantineReason: reason, quarantineLeadId: session.leadId },
    });
    result.filesQuarantined += count;
  }
  if (result.customersMarked || result.filesQuarantined) {
    console.warn(
      `[suspicion] ${result.customersMarked} cliente(s) suspeito(s), ${result.filesQuarantined} arquivo(s) em quarentena`,
    );
  }
  return result;
}

/** Best-effort trigger after a write (registration, block, discard). */
export function sweepSuspectsSoon(): void {
  void runSuspicionSweep().catch((error) => console.warn("[suspicion] varredura falhou", error));
}

/**
 * The team trusts this customer: the suspect mark goes, the quarantined files
 * come back, and the sweep never marks either again.
 */
export async function trustCustomer(customerId: string, userId: string, now = new Date()): Promise<number> {
  await prisma.customer.update({
    where: { id: customerId },
    data: { trustedAt: now, trustedByUserId: userId, suspectAt: null, suspectReason: null, suspectLeadId: null },
  });
  const { count } = await prisma.document.updateMany({
    where: { ownerType: "CUSTOMER", ownerId: customerId, quarantinedAt: { not: null } },
    data: { quarantinedAt: null, quarantineReleasedAt: now, quarantineReleasedByUserId: userId },
  });
  return count;
}

/** What the customer's screen says about suspicion, portal and quarantine. */
export async function customerSafety(customerId: string) {
  const [row, quarantined, rentals] = await Promise.all([
    prisma.customer.findUnique({
      where: { id: customerId },
      select: {
        suspectAt: true,
        suspectReason: true,
        suspectLeadId: true,
        trustedAt: true,
        portalBlockedAt: true,
        portalBlockedReason: true,
      },
    }),
    prisma.document.count({ where: { ownerType: "CUSTOMER", ownerId: customerId, quarantinedAt: { not: null } } }),
    prisma.rental.count({ where: { customerId } }),
  ]);
  return {
    suspect: row?.suspectAt
      ? { at: row.suspectAt, reason: row.suspectReason, leadId: row.suspectLeadId }
      : null,
    trustedAt: row?.trustedAt ?? null,
    quarantinedFiles: quarantined,
    portal: {
      blocked: row?.portalBlockedAt ? { at: row.portalBlockedAt, reason: row.portalBlockedReason } : null,
      /** The portal only opens for whoever has a rental (rule of 2026-12-22). */
      hasRental: rentals > 0,
      allowed: rentals > 0 && !row?.portalBlockedAt,
    },
  };
}
