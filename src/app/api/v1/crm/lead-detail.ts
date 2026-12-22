import { lostReasonLabel, type Lead } from "@/core/crm/lead.entity";
import { isSessionExpired } from "@/core/questionnaire/questionnaire.entity";
import { container } from "@/infra/container";
import { env } from "@/infra/config/env";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { toLeadDetailDto } from "./lead-dto";
import { technicalSheet } from "./lead-quality-dto";
import { networkLinkedLeadIds, toPublicBlockDto } from "./lead-block";
import { blockKeysOf } from "@/core/crm/public-block.service";

/**
 * Every attempt of the same prospect: the root lead and all its reopenings
 * (each reopen is a COPY pointing at the one it came from), oldest first.
 */
function reopenChain(lead: Lead, all: Lead[]): Lead[] {
  const byId = new Map(all.map((l) => [l.id, l]));
  let root = lead;
  const seen = new Set<string>([root.id]);
  while (root.reopenedFromId && byId.has(root.reopenedFromId)) {
    if (seen.has(root.reopenedFromId)) break;
    root = byId.get(root.reopenedFromId)!;
    seen.add(root.id);
  }
  const chain: Lead[] = [];
  const queue = [root];
  const visited = new Set<string>();
  while (queue.length) {
    const current = queue.shift()!;
    if (visited.has(current.id)) continue;
    visited.add(current.id);
    chain.push(current);
    queue.push(...all.filter((l) => l.reopenedFromId === current.id));
  }
  return chain.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** The lead detail (GET, and the answer of the CRM writes). See the GET doc. */
export async function leadDetail(id: string) {
  const lead = await container.crm.getLead(id); // 404 if missing

  const [all, activities, proposals, questionnaire, plan, allSignals] = await Promise.all([
    container.crm.listLeads(),
    container.crm.listActivities(id),
    container.proposals.listByLead(id),
    container.questionnaire.latestForLead(id),
    container.plans.findById(lead.interestedPlanId),
    container.leadSignals.list(),
  ]);
  const quality = await container.leadSignals.assess(all, allSignals);
  const ownSignals = allSignals.filter((s) => s.leadId === lead.id);
  const linkedByNetwork = networkLinkedLeadIds(lead.id, allSignals);
  const activeBlocks = await container.publicBlocks.activeFor(ownSignals);
  const blockKeys = blockKeysOf(ownSignals);
  const linkedBlockKeys = blockKeysOf(allSignals.filter((s) => linkedByNetwork.includes(s.leadId)));
  const [activityDocs, proposalDocs] = await Promise.all([
    Promise.all(
      activities.map((a) =>
        container.documents.listByOwner("LEAD_ACTIVITY", a.id),
      ),
    ),
    container.documents.byIds(
      proposals.map((p) => p.documentId).filter((d): d is string => !!d),
    ),
  ]);
  const docById = new Map(proposalDocs.map((d) => [d.id, d]));
  const questionnaireOpen =
    !!questionnaire &&
    !questionnaire.submittedAt &&
    !isSessionExpired(questionnaire);

  return {
    ...toLeadDetailDto(lead, quality.get(lead.id)),
    technical: {
      ...technicalSheet(lead, ownSignals, all, allSignals, quality),
      /**
       * Block on the public forms: what is blocked now (matching this lead's
       * IPs/browser ids) and what "Bloquear" would block — this lead's keys
       * and, with the linked option, those of the leads tied by device/IP.
       */
      block: {
        active: activeBlocks.map(toPublicBlockDto),
        keys: blockKeys.length,
        linkedLeads: linkedByNetwork.length,
        linkedKeys: linkedBlockKeys.filter(
          (k) => !blockKeys.some((o) => o.kind === k.kind && o.value === k.value),
        ).length,
      },
    },
    interestedPlan: plan
      ? {
          id: plan.id,
          name: plan.name,
          rate: plan.rate,
          ratePeriod: plan.ratePeriod,
          durationMonths: plan.durationMonths,
        }
      : null,
    questionnaire: questionnaire
      ? {
          step: questionnaire.step,
          submittedAt: questionnaire.submittedAt,
          expiresAt: questionnaire.expiresAt,
          expired: isSessionExpired(questionnaire),
          /** Link to send the prospect — only while open (not sent, not expired). */
          link: questionnaireOpen
            ? `${env.SPA_CLIENTE_URL}/questionario/${questionnaire.token}`
            : null,
        }
      : null,
    activities: activities.map((a, i) => ({
      id: a.id,
      type: a.type,
      note: a.note,
      createdByName: a.createdByName,
      createdAt: a.createdAt,
      documents: activityDocs[i].map(toDocumentDto),
    })),
    proposals: proposals.map((p) => {
      const doc = p.documentId ? docById.get(p.documentId) : null;
      return {
        id: p.id,
        status: p.status,
        rejectionReason: p.rejectionReason,
        renderedHtml: p.renderedHtml,
        document: doc ? toDocumentDto(doc) : null,
        createdAt: p.createdAt,
      };
    }),
    chain: reopenChain(lead, all).map((l) => ({
      id: l.id,
      name: l.name,
      status: l.status,
      lostReasons: l.lostReasons.map((code) => ({
        code,
        label: lostReasonLabel(code),
      })),
      lostReason: l.lostReason,
      reopenReason: l.reopenReason,
      createdAt: l.createdAt,
      current: l.id === lead.id,
    })),
  };
}
