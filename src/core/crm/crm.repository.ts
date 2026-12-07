import type { CampaignLink, CreateCampaignLinkInput } from "./campaign-link.entity";
import type {
  CreateLeadInput,
  Lead,
  LeadActivity,
  LeadActivityType,
  LeadStatus,
  LeadTouch,
} from "./lead.entity";

export interface CampaignLinkRepository {
  create(
    data: CreateCampaignLinkInput & { code: string; companyId: string | null },
  ): Promise<CampaignLink>;
  listAll(): Promise<CampaignLink[]>;
  findByCode(code: string): Promise<CampaignLink | null>;
  findById(id: string): Promise<CampaignLink | null>;
  /** Apaga o link; os leads que vieram dele são desvinculados (atribuição
   *  por origem, gravada no próprio lead, é preservada). */
  delete(id: string): Promise<void>;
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
  findByIds(ids: string[]): Promise<Lead[]>;
  findById(id: string): Promise<Lead | null>;
  /** Lead ligado a este cliente (o mais recente, se houver mais de um). */
  findByCustomerId(customerId: string): Promise<Lead | null>;
  updateStatus(id: string, status: LeadStatus): Promise<Lead>;
  update(
    id: string,
    data: {
      notes?: string | null;
      customerId?: string | null;
      lostReason?: string | null;
      lostReasons?: string[];
      workApps?: string[];
      appsExperience?: string | null;
      incomeType?: string | null;
      wantsOwnVehicle?: boolean | null;
      interestedPlanId?: string | null;
      qualifiedAt?: Date | null;
      email?: string | null;
      desiredModelId?: string | null;
      desiredVehicle?: string | null;
      /** Last-touch attribution (the visit that brought the lead back). */
      last?: LeadTouch;
    },
  ): Promise<Lead>;
  delete(id: string): Promise<void>;
  /** Apaga todos os leads de teste (isTest) — limpa a poluição do funil.
   *  Retorna quantos foram removidos. */
  deleteAllTest(): Promise<number>;
  /** Métricas EXCLUEM leads de teste (isTest). */
  countByStatus(): Promise<Record<LeadStatus, number>>;
  statsBySource(): Promise<LeadSourceStat[]>;
  /** Perdas por motivo mapeado (relatório). */
  lostReasonStats(): Promise<{ code: string; count: number }[]>;
  /** Real leads discarded as invalid or duplicate (out of the funnel). */
  countDiscarded(): Promise<number>;
}

export interface LeadActivityRepository {
  create(data: {
    leadId: string;
    type: LeadActivityType;
    note: string | null;
    createdByUserId: string | null;
  }): Promise<LeadActivity>;
  listByLead(leadId: string): Promise<LeadActivity[]>;
  findByIds(ids: string[]): Promise<LeadActivity[]>;
}
