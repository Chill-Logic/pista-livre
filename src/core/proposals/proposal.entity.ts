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

/** Proposta emitida para um lead (snapshot HTML + variáveis). */
export interface Proposal {
  id: string;
  leadId: string;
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
