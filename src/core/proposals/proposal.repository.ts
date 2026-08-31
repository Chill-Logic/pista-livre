import type {
  Proposal,
  ProposalClause,
  ProposalStatus,
  ProposalTemplate,
} from "./proposal.entity";

export interface CreateProposalData {
  leadId: string;
  templateId: string | null;
  templateVersion: number;
  vehicleId: string | null;
  selectedClauses: string[];
  renderedHtml: string;
  variables: Record<string, unknown>;
  documentId: string | null;
  status: ProposalStatus;
}

export interface ProposalRepository {
  create(data: CreateProposalData): Promise<Proposal>;
  findById(id: string): Promise<Proposal | null>;
  findByLeadId(leadId: string): Promise<Proposal[]>;
  updateStatus(
    id: string,
    status: ProposalStatus,
    rejectionReason?: string | null,
  ): Promise<Proposal>;
  delete(id: string): Promise<void>;
}

export interface CreateProposalTemplateData {
  name: string;
  slug: string;
  bodyHtml: string;
  clauses: ProposalClause[];
  version: number;
  active: boolean;
}

export type UpdateProposalTemplateData = Omit<
  CreateProposalTemplateData,
  "slug"
>;

export interface ProposalTemplateRepository {
  create(data: CreateProposalTemplateData): Promise<ProposalTemplate>;
  findById(id: string): Promise<ProposalTemplate | null>;
  findBySlug(slug: string): Promise<ProposalTemplate | null>;
  list(): Promise<ProposalTemplate[]>;
  listActive(): Promise<ProposalTemplate[]>;
  update(
    id: string,
    data: UpdateProposalTemplateData,
  ): Promise<ProposalTemplate>;
  delete(id: string): Promise<void>;
}
