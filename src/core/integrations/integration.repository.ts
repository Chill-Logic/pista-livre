import type { Integration } from "./integration.entity";

export interface IntegrationRepository {
  listByCompany(companyId: string): Promise<Integration[]>;
  /** Decrypted config for one provider, or null if not configured. */
  findConfig(
    companyId: string,
    provider: string,
  ): Promise<Record<string, string> | null>;
  /** Create/replace a provider's config (repo handles encryption). */
  upsert(
    companyId: string,
    provider: string,
    config: Record<string, string>,
    active: boolean,
  ): Promise<Integration>;
}
