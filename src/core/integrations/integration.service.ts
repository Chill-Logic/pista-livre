import { NotFoundError, ValidationError } from "../shared/errors";
import type { CompanyRepository } from "../companies/company.repository";
import {
  INTEGRATION_CATALOG,
  catalogFor,
  type IntegrationView,
} from "./integration.entity";
import type { IntegrationRepository } from "./integration.repository";

/**
 * Manage per-company provider integrations. Config values live encrypted in the
 * DB (the repo does the crypto); this service validates against the catalog and
 * exposes a UI-safe view (secrets never leave the server).
 */
export class IntegrationService {
  constructor(
    private readonly repo: IntegrationRepository,
    private readonly companies: CompanyRepository,
  ) {}

  /** Decrypted config for a provider (used by the adapter config resolvers). */
  async getConfig(
    companyId: string,
    provider: string,
  ): Promise<Record<string, string> | null> {
    return this.repo.findConfig(companyId, provider);
  }

  /** Catalog + stored state for the current company (no secret values leak). */
  async listForCurrentCompany(): Promise<IntegrationView[]> {
    const company = await this.companies.getCurrent();
    if (!company) throw new NotFoundError("Empresa");
    const stored = await this.repo.listByCompany(company.id);
    const byProvider = new Map(stored.map((i) => [i.provider, i]));

    return INTEGRATION_CATALOG.map((def) => {
      const existing = byProvider.get(def.provider);
      const config = existing?.config ?? {};
      return {
        provider: def.provider,
        label: def.label,
        hint: def.hint,
        configured: !!existing,
        active: existing?.active ?? true,
        fields: def.fields.map((f) => ({
          key: f.key,
          label: f.label,
          secret: f.secret,
          required: f.required,
          placeholder: f.placeholder,
          multiline: f.multiline,
          options: f.options,
          choices: f.choices,
          file: f.file,
          accept: f.accept,
          help: f.help,
          value: f.secret ? "" : (config[f.key] ?? ""),
          isSet: !!config[f.key],
        })),
      };
    });
  }

  /**
   * Save a provider's config. Secret fields left blank KEEP the stored value
   * (so staff needn't retype secrets); non-secret fields are always taken from
   * the form. Validates required fields end up populated.
   */
  async save(
    provider: string,
    values: Record<string, string>,
    active: boolean,
  ): Promise<void> {
    const def = catalogFor(provider);
    if (!def) throw new ValidationError("Integração desconhecida");
    const company = await this.companies.getCurrent();
    if (!company) throw new NotFoundError("Empresa");

    const existing =
      (await this.repo.findConfig(company.id, provider)) ?? {};
    const merged: Record<string, string> = { ...existing };

    for (const field of def.fields) {
      const submitted = (values[field.key] ?? "").trim();
      if (field.secret && !submitted) {
        // keep whatever is already stored (blank = "don't change")
        continue;
      }
      merged[field.key] = submitted;
    }

    for (const field of def.fields) {
      if (field.required && !merged[field.key]) {
        throw new ValidationError(`Preencha o campo "${field.label}"`);
      }
      const value = merged[field.key];
      if (field.choices && value && !field.choices.some((c) => c.value === value)) {
        throw new ValidationError(`Escolha uma opção válida em "${field.label}"`);
      }
    }

    await this.repo.upsert(company.id, provider, merged, active);
  }
}
