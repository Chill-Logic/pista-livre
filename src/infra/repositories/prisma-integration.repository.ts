import type { PrismaClient, Integration as Row } from "@prisma/client";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import type {
  Integration,
  IntegrationProvider,
} from "@/core/integrations/integration.entity";
import type { IntegrationRepository } from "@/core/integrations/integration.repository";

/** The config JSON is stored as a single encrypted blob (enc:v1:…). */
function decodeConfig(stored: string): Record<string, string> {
  try {
    return JSON.parse(fieldCipher.decrypt(stored)) as Record<string, string>;
  } catch {
    return {};
  }
}

function toEntity(row: Row): Integration {
  return {
    id: row.id,
    provider: row.provider as IntegrationProvider,
    config: decodeConfig(row.config),
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaIntegrationRepository implements IntegrationRepository {
  constructor(private readonly db: PrismaClient) {}

  async listByCompany(companyId: string): Promise<Integration[]> {
    const rows = await this.db.integration.findMany({ where: { companyId } });
    return rows.map(toEntity);
  }

  async findConfig(
    companyId: string,
    provider: string,
  ): Promise<Record<string, string> | null> {
    const row = await this.db.integration.findUnique({
      where: { companyId_provider: { companyId, provider } },
    });
    if (!row || !row.active) return null;
    return decodeConfig(row.config);
  }

  async upsert(
    companyId: string,
    provider: string,
    config: Record<string, string>,
    active: boolean,
  ): Promise<Integration> {
    const encrypted = fieldCipher.encrypt(JSON.stringify(config));
    const row = await this.db.integration.upsert({
      where: { companyId_provider: { companyId, provider } },
      update: { config: encrypted, active },
      create: { companyId, provider, config: encrypted, active },
    });
    return toEntity(row);
  }
}
