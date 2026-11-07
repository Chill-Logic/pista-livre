import { NextResponse } from "next/server";
import { lostReasonLabel, type Lead } from "@/core/crm/lead.entity";
import { isSessionExpired } from "@/core/questionnaire/questionnaire.entity";
import { container } from "@/infra/container";
import { env } from "@/infra/config/env";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toLeadDetailDto } from "../../lead-dto";

export const OPTIONS = preflight;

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

/**
 * GET /api/v1/crm/leads/:id → the lead + activity trail (with attachments),
 * reopen chain, proposals, questionnaire and the plan picked in it. The
 * questionnaire's `draft` (encrypted, has CPF/RG/address) is NEVER exposed —
 * only what the gestão page shows: link/validity, step and when it was sent.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const lead = await container.crm.getLead(id); // 404 if missing

    const [all, activities, proposals, questionnaire, plan] = await Promise.all([
      container.crm.listLeads(),
      container.crm.listActivities(id),
      container.proposals.listByLead(id),
      container.questionnaire.latestForLead(id),
      container.plans.findById(lead.interestedPlanId),
    ]);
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

    return NextResponse.json({
      ...toLeadDetailDto(lead),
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
              ? `${env.APP_URL}/questionario/${questionnaire.token}`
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
    });
  },
);
