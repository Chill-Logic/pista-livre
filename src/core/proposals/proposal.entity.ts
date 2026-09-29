export const PROPOSAL_STATUSES = ["SENT", "ACCEPTED", "REJECTED"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** Uma cláusula OPCIONAL da proposta — vira checkbox na emissão. O `html` pode
 *  conter {{variáveis}} (resolvidas no merge, como o caucaoClause do contrato). */
export interface ProposalClause {
  key: string;
  label: string;
  html: string;
}

/** Modelo gerenciável da "Proposta de locação" (minuta). */
export interface ProposalTemplate {
  id: string;
  name: string;
  slug: string;
  bodyHtml: string;
  clauses: ProposalClause[];
  version: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Termos preenchidos pelo staff ao emitir a proposta (viram variáveis). */
export interface ProposalInputs {
  vehicleId: string | null;
  rate: number | null;
  ratePeriod: string | null; // RatePeriod (DAILY/WEEKLY/MONTHLY/YEARLY)
  cautionTotal: number | null;
  startDate: string | null; // yyyy-mm-dd
  notes: string | null;
}

/** Para quem a proposta é endereçada quando NÃO há lead (avulsa). */
export interface ProposalRecipient {
  name: string;
  phone: string | null;
  email: string | null;
}

/**
 * Proposta emitida (snapshot HTML + variáveis). `leadId` null = AVULSA: saiu
 * para alguém que não está no funil, e o destinatário vive congelado aqui.
 */
export interface Proposal {
  id: string;
  leadId: string | null;
  /** Destinatário congelado — preenchido também quando veio de um lead. */
  recipientName: string | null;
  recipientPhone: string | null;
  recipientEmail: string | null;
  templateId: string | null;
  templateVersion: number;
  vehicleId: string | null;
  selectedClauses: string[];
  renderedHtml: string;
  variables: Record<string, unknown>;
  documentId: string | null;
  status: ProposalStatus;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Nome a exibir numa lista. A coluna é a fonte; o snapshot de variáveis é o
 * fallback das propostas anteriores ao backfill.
 */
export function proposalRecipientName(proposal: Proposal): string {
  if (proposal.recipientName) return proposal.recipientName;
  const lead = proposal.variables?.lead as { name?: unknown } | undefined;
  return typeof lead?.name === "string" && lead.name ? lead.name : "Sem nome";
}
