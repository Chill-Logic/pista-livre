import type {
  QuestionnaireDraft,
  QuestionnaireSession,
  QuestionnaireStep,
} from "./questionnaire.entity";

export interface CreateQuestionnaireSessionData {
  token: string;
  leadId: string | null;
  campaignLinkId: string | null;
  expiresAt: Date;
  companyId: string | null;
}

export interface UpdateQuestionnaireSessionData {
  step?: QuestionnaireStep;
  planId?: string | null;
  customerId?: string | null;
  /** Cifrado no repositório (PII) antes de persistir. */
  draft?: QuestionnaireDraft | null;
  submittedAt?: Date | null;
  expiresAt?: Date;
}

export interface QuestionnaireSessionRepository {
  create(
    data: CreateQuestionnaireSessionData,
  ): Promise<QuestionnaireSession>;
  findByToken(token: string): Promise<QuestionnaireSession | null>;
  /** Sessão mais recente de um lead (o link que o SDR já mandou). */
  findLatestByLead(leadId: string): Promise<QuestionnaireSession | null>;
  update(
    id: string,
    data: UpdateQuestionnaireSessionData,
  ): Promise<QuestionnaireSession>;
}
