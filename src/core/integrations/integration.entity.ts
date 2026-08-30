/**
 * External-provider integrations, configured per company and stored (encrypted)
 * in the DB instead of env — so staff can set the keys without a deploy. Each
 * supported provider declares its fields in the CATALOG below, which drives a
 * dynamic form. Adding a new provider (Inter/C6) = a new catalog entry + its
 * adapter reading the config.
 */
export type IntegrationProvider = "asaas" | "clicksign";

export interface IntegrationFieldDef {
  key: string;
  label: string;
  /** Secret fields are never sent back to the client; shown as "configurado". */
  secret: boolean;
  required: boolean;
  placeholder?: string;
}

export interface IntegrationProviderDef {
  provider: IntegrationProvider;
  label: string;
  hint?: string;
  fields: IntegrationFieldDef[];
}

export const INTEGRATION_CATALOG: IntegrationProviderDef[] = [
  {
    provider: "asaas",
    label: "Asaas — cobranças, pix e NF",
    hint: "Gateway de entrada (cobranças). Chave e token do painel do Asaas.",
    fields: [
      {
        key: "apiUrl",
        label: "API URL",
        secret: false,
        required: true,
        placeholder: "https://api.asaas.com/v3 (prod) ou sandbox",
      },
      { key: "apiKey", label: "API Key ($aact_…)", secret: true, required: true },
      {
        key: "webhookToken",
        label: "Webhook Token",
        secret: true,
        required: false,
      },
    ],
  },
  {
    provider: "clicksign",
    label: "Clicksign — assinatura de contrato",
    fields: [
      {
        key: "apiUrl",
        label: "API URL",
        secret: false,
        required: true,
        placeholder: "https://app.clicksign.com",
      },
      { key: "apiToken", label: "API Token", secret: true, required: true },
      {
        key: "webhookSecret",
        label: "Webhook Secret (HMAC)",
        secret: true,
        required: false,
      },
    ],
  },
];

export function catalogFor(
  provider: string,
): IntegrationProviderDef | undefined {
  return INTEGRATION_CATALOG.find((p) => p.provider === provider);
}

export interface Integration {
  id: string;
  provider: IntegrationProvider;
  config: Record<string, string>;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** UI-safe view of a provider: catalog + whether each field is set (no secrets). */
export interface IntegrationView {
  provider: IntegrationProvider;
  label: string;
  hint?: string;
  configured: boolean;
  active: boolean;
  fields: {
    key: string;
    label: string;
    secret: boolean;
    required: boolean;
    placeholder?: string;
    /** Non-secret value (prefilled); empty for secrets. */
    value: string;
    /** Whether a value is stored (so the UI can show "configurado" for secrets). */
    isSet: boolean;
  }[];
}
