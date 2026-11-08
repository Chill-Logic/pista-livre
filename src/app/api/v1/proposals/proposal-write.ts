import type { ProposalInputs } from "@/core/proposals/proposal.entity";
import type { ProposalTarget } from "@/core/proposals/proposal.service";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { proposalRefs, toProposalItem } from "./proposal-dto";

type Body = Record<string, unknown>;

const str = (v: unknown): string | null =>
  v == null ? null : String(v).trim() || null;
const num = (v: unknown): number | null => {
  const s = v == null ? "" : String(v).trim();
  const n = Number(s);
  return s && Number.isFinite(n) ? n : null;
};

/**
 * `leadId` → the CRM flow; without it the proposal is STANDALONE and goes to
 * `recipient{name, phone?, email?}` (name required).
 */
export function readTarget(body: Body): ProposalTarget {
  const leadId = str(body.leadId);
  if (leadId) return { leadId, recipient: null };
  const r = (body.recipient ?? {}) as Body;
  const name = str(r.name);
  if (!name) {
    const m = "Informe o nome do destinatário";
    throw new ValidationError(m, { "recipient.name": m });
  }
  return { leadId: null, recipient: { name, phone: str(r.phone), email: str(r.email) } };
}

/** `inputs{vehicleId?, rate?, ratePeriod?, cautionTotal?, startDate?, notes?}` → the terms. */
export function readInputs(body: Body): ProposalInputs {
  const i = (body.inputs ?? {}) as Body;
  return {
    vehicleId: str(i.vehicleId),
    rate: num(i.rate),
    ratePeriod: str(i.ratePeriod),
    cautionTotal: num(i.cautionTotal),
    startDate: str(i.startDate),
    notes: str(i.notes),
  };
}

export function readClauses(body: Body): string[] {
  return Array.isArray(body.clauses) ? body.clauses.map(String) : [];
}

/** The proposal as GET /proposals/:id shows it (without the template block). */
export async function proposalItemById(id: string) {
  const p = await container.proposals.getById(id);
  return toProposalItem(p, await proposalRefs([p]));
}
