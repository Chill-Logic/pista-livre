import type { CampaignLink, CreateCampaignLinkInput } from "./campaign-link.entity";
import type {
  CreateLeadInput,
  Lead,
  LeadActivity,
  LeadActivityType,
  LeadStatus,
} from "./lead.entity";

export interface CampaignLinkRepository {
  create(
    data: CreateCampaignLinkInput & { code: string; companyId: string | null },
  ): Promise<CampaignLink>;
  listAll(): Promise<CampaignLink[]>;
  findByCode(code: string): Promise<CampaignLink | null>;
  findById(id: string): Promise<CampaignLink | null>;
}

/** Aggregate counts for the funnel/attribution dashboard. */
export interface LeadSourceStat {
  source: string;
  total: number;
  won: number;
}

export interface LeadRepository {
  create(data: CreateLeadInput & { companyId: string | null }): Promise<Lead>;
  listAll(): Promise<Lead[]>;
  findById(id: string): Promise<Lead | null>;
  updateStatus(id: string, status: LeadStatus): Promise<Lead>;
  update(
    id: string,
    data: {
      notes?: string | null;
      customerId?: string | null;
      lostReason?: string | null;
      lostReasons?: string[];
    },
  ): Promise<Lead>;
  delete(id: string): Promise<void>;
  /** Métricas EXCLUEM leads de teste (isTest). */
  countByStatus(): Promise<Record<LeadStatus, number>>;
  statsBySource(): Promise<LeadSourceStat[]>;
  /** Perdas por motivo mapeado (relatório). */
  lostReasonStats(): Promise<{ code: string; count: number }[]>;
}

export interface LeadActivityRepository {
  create(data: {
    leadId: string;
    type: LeadActivityType;
    note: string | null;
    createdByUserId: string | null;
  }): Promise<LeadActivity>;
  listByLead(leadId: string): Promise<LeadActivity[]>;
}
