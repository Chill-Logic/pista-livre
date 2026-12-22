import type {
  PrismaClient,
  QuestionnaireSession as Row,
} from "@prisma/client";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import type {
  QuestionnaireDraft,
  QuestionnairePrefill,
  QuestionnaireSession,
  QuestionnaireStep,
} from "@/core/questionnaire/questionnaire.entity";
import type {
  CreateQuestionnaireSessionData,
  QuestionnaireSessionRepository,
  UpdateQuestionnaireSessionData,
} from "@/core/questionnaire/questionnaire.repository";

/** O rascunho do cadastro tem PII (CPF, RG, endereço) → blob cifrado, como o
 *  config de Integration. Valor legado/plaintext passa direto no decrypt. */
function decodeDraft(stored: string | null): QuestionnaireDraft | null {
  if (!stored) return null;
  try {
    return JSON.parse(fieldCipher.decrypt(stored)) as QuestionnaireDraft;
  } catch {
    return null;
  }
}

function decodePrefill(stored: string | null): QuestionnairePrefill | null {
  if (!stored) return null;
  try {
    return JSON.parse(fieldCipher.decrypt(stored)) as QuestionnairePrefill;
  } catch {
    return null;
  }
}

function toEntity(row: Row): QuestionnaireSession {
  return {
    id: row.id,
    token: row.token,
    leadId: row.leadId,
    campaignLinkId: row.campaignLinkId,
    step: row.step as QuestionnaireStep,
    planId: row.planId,
    customerId: row.customerId,
    draft: decodeDraft(row.draft),
    prefill: decodePrefill(row.prefill),
    submittedAt: row.submittedAt,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaQuestionnaireSessionRepository
  implements QuestionnaireSessionRepository
{
  constructor(private readonly db: PrismaClient) {}

  async create(
    data: CreateQuestionnaireSessionData,
  ): Promise<QuestionnaireSession> {
    const { prefill, ...rest } = data;
    const row = await this.db.questionnaireSession.create({
      data: {
        ...rest,
        prefill: prefill ? fieldCipher.encrypt(JSON.stringify(prefill)) : null,
      },
    });
    return toEntity(row);
  }

  async findByToken(token: string): Promise<QuestionnaireSession | null> {
    if (!token) return null;
    const row = await this.db.questionnaireSession.findUnique({
      where: { token },
    });
    return row ? toEntity(row) : null;
  }

  async findLatestByLead(
    leadId: string,
  ): Promise<QuestionnaireSession | null> {
    const row = await this.db.questionnaireSession.findFirst({
      where: { leadId },
      orderBy: { createdAt: "desc" },
    });
    return row ? toEntity(row) : null;
  }

  async update(
    id: string,
    data: UpdateQuestionnaireSessionData,
  ): Promise<QuestionnaireSession> {
    const row = await this.db.questionnaireSession.update({
      where: { id },
      data: {
        ...(data.step !== undefined ? { step: data.step } : {}),
        ...(data.planId !== undefined ? { planId: data.planId } : {}),
        ...(data.customerId !== undefined
          ? { customerId: data.customerId }
          : {}),
        ...(data.draft !== undefined
          ? {
              draft: data.draft
                ? fieldCipher.encrypt(JSON.stringify(data.draft))
                : null,
            }
          : {}),
        ...(data.submittedAt !== undefined
          ? { submittedAt: data.submittedAt }
          : {}),
        ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt } : {}),
      },
    });
    return toEntity(row);
  }
}
