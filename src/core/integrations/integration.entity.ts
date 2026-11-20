/**
 * External-provider integrations, configured per company and stored (encrypted)
 * in the DB instead of env — so staff can set the keys without a deploy. Each
 * supported provider declares its fields in the CATALOG below, which drives a
 * dynamic form. Adding a new provider (Inter/C6) = a new catalog entry + its
 * adapter reading the config.
 */
export type IntegrationProvider = "asaas" | "clicksign" | "inter" | "ai" | "whatsapp";

export interface IntegrationFieldDef {
  key: string;
  label: string;
  /** Secret fields are never sent back to the client; shown as "configurado". */
  secret: boolean;
  required: boolean;
  placeholder?: string;
  /** Render as a textarea (multi-line values, e.g. pasted PEM). */
  multiline?: boolean;
  /** Render as a checkbox group. Stored value = checked options, space-joined. */
  options?: { value: string; label: string }[];
  /** Render as a single-choice select. Stored value = the chosen one. */
  choices?: { value: string; label: string }[];
  /** Render as a file upload; the file content is read as text and stored. */
  file?: boolean;
  /** `accept` attribute for a file field (e.g. ".crt,.pem"). */
  accept?: string;
  /** Small helper shown under the field (e.g. where to find it in the IB). */
  help?: string;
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
  {
    provider: "whatsapp",
    label: "WhatsApp — Livrinho no grupo",
    hint: "A ponte do WhatsApp (whatsapp-bridge) e a chave do bot dela. Depois de salvar, conecte e escolha os grupos na aba WhatsApp.",
    fields: [
      {
        key: "bridgeUrl",
        label: "Endereço da ponte",
        secret: false,
        required: true,
        placeholder: "http://localhost:3100",
      },
      {
        key: "botKey",
        label: "Chave do bot (wbk_…)",
        secret: true,
        required: true,
        help: "Gerada na ponte para este bot: só mexe nele. Fica cifrada no banco e nunca é reexibida.",
      },
      {
        key: "backendUrl",
        label: "Endereço deste sistema para a ponte",
        secret: false,
        required: false,
        placeholder: "Vazio = o endereço do sistema",
        help: "Por onde a ponte chama o Livrinho. No Railway, o endereço interno do serviço.",
      },
      {
        key: "accessClientId",
        label: "Cloudflare Access — Client ID",
        secret: false,
        required: false,
        help: "Só quando a ponte está atrás de um túnel da Cloudflare com Access (token de serviço). Vazio = sem Access.",
      },
      {
        key: "accessClientSecret",
        label: "Cloudflare Access — Client Secret",
        secret: true,
        required: false,
        help: "O segredo do mesmo token de serviço. Fica cifrado e nunca é reexibido.",
      },
    ],
  },
  {
    provider: "inter",
    label: "Banco Inter — pix e extrato (mTLS + OAuth)",
    hint: "Autenticação por mTLS (certificado + chave) + OAuth client_credentials. Candidato a executar o pix de reembolso.",
    fields: [
      {
        key: "baseUrl",
        label: "Base URL",
        secret: false,
        required: true,
        placeholder:
          "https://cdpj.partners.bancointer.com.br (prod) · https://cdpj-sandbox.partners.uatinter.co (sandbox)",
      },
      {
        key: "clientId",
        label: "Client Id",
        secret: false,
        required: true,
        help: "No detalhe da aplicação no Internet Banking Empresas (não vem junto do certificado).",
      },
      {
        key: "clientSecret",
        label: "Client Secret",
        secret: true,
        required: true,
        help: "No mesmo detalhe da aplicação no IB.",
      },
      {
        key: "scopes",
        label: "Scopes",
        secret: false,
        required: false,
        help: "Marque exatamente os escopos habilitados na aplicação do IB.",
        options: [
          { value: "extrato.read", label: "Extrato e saldo (extrato.read)" },
          {
            value: "pagamento-pix.write",
            label: "Enviar pix / pagamento (pagamento-pix.write)",
          },
          {
            value: "pagamento-pix.read",
            label: "Consultar pix enviados (pagamento-pix.read)",
          },
          {
            value: "pagamento-boleto.write",
            label: "Pagar boletos (pagamento-boleto.write)",
          },
          {
            value: "pagamento-boleto.read",
            label: "Consultar pagamentos (pagamento-boleto.read)",
          },
          {
            value: "boleto-cobranca.write",
            label: "Cobrança — emitir (boleto-cobranca.write)",
          },
          {
            value: "boleto-cobranca.read",
            label: "Cobrança — consultar (boleto-cobranca.read)",
          },
          { value: "cob.write", label: "Pix cobrança imediata — criar (cob.write)" },
          {
            value: "cob.read",
            label: "Pix cobrança imediata — consultar (cob.read)",
          },
          { value: "pix.write", label: "Pix — devolução/gerência (pix.write)" },
          { value: "pix.read", label: "Pix — consulta (pix.read)" },
          {
            value: "webhook-banking.write",
            label: "Webhook banking — configurar (webhook-banking.write)",
          },
          {
            value: "webhook-banking.read",
            label: "Webhook banking — consultar (webhook-banking.read)",
          },
          {
            value: "webhook.write",
            label: "Webhook pix — configurar (webhook.write)",
          },
          {
            value: "webhook.read",
            label: "Webhook pix — consultar (webhook.read)",
          },
        ],
      },
      {
        key: "scopesExtra",
        label: "Outros escopos",
        secret: false,
        required: false,
        placeholder: "algum.escopo outro.escopo",
        help: "Opcional — escopos não listados acima, separados por espaço.",
      },
      {
        key: "certificate",
        label: "Certificado (.crt / .pem)",
        secret: true,
        required: true,
        file: true,
        accept: ".crt,.pem,.cer",
        help: "Arquivo do certificado gerado no IB.",
      },
      {
        key: "privateKey",
        label: "Chave privada (.key / .pem)",
        secret: true,
        required: true,
        file: true,
        accept: ".key,.pem",
        help: "Arquivo da chave privada. Fica cifrada no banco; nunca é reexibida.",
      },
      {
        key: "contaCorrente",
        label: "Conta-corrente (x-conta-corrente)",
        secret: false,
        required: false,
        help: "Só necessário se a aplicação tem mais de uma conta. Usado nos endpoints de pix/extrato.",
      },
      {
        key: "pixReceivingKey",
        label: "Chave pix de recebimento",
        secret: false,
        required: false,
        help: "Chave da conta Inter que RECEBE pix, EXATAMENTE como está registrada no banco: CPF/CNPJ só dígitos, telefone com +55, e-mail em minúsculas, ou a chave aleatória. Vai no caminho da URL do webhook — formato diferente = recusa. Só necessária para o webhook de pix recebido; exige o escopo webhook.write.",
      },
    ],
  },
  // The AI that personalizes contracts and proposals. Replaced the GEMINI_* env
  // (owner's decision, 2026-11-09): the provider is picked here, no deploy.
  {
    provider: "ai",
    label: "Inteligência artificial — personalizar contratos e propostas",
    hint: "Escolha o provedor, o modelo e a chave da API. Vale na hora, sem publicar de novo.",
    fields: [
      {
        key: "provider",
        label: "Provedor",
        secret: false,
        required: true,
        choices: [
          { value: "anthropic", label: "Anthropic (Claude)" },
          { value: "openai", label: "OpenAI" },
          { value: "gemini", label: "Google Gemini" },
        ],
      },
      {
        key: "model",
        label: "Modelo",
        secret: false,
        required: true,
        placeholder: "claude-opus-5-5",
        help: "O nome exato do modelo no provedor. Anthropic: claude-opus-5-5 (o mais capaz), claude-sonnet-5-5 (equilíbrio entre qualidade e custo) ou claude-haiku-5-5 (o mais rápido e o mais barato). OpenAI e Gemini: o nome que o painel deles mostra.",
      },
      {
        key: "apiKey",
        label: "Chave da API",
        secret: true,
        required: true,
        help: "Gerada no painel do provedor. Fica cifrada no banco e nunca é reexibida.",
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
    multiline?: boolean;
    options?: { value: string; label: string }[];
    choices?: { value: string; label: string }[];
    file?: boolean;
    accept?: string;
    help?: string;
    /** Non-secret value (prefilled); empty for secrets. */
    value: string;
    /** Whether a value is stored (so the UI can show "configurado" for secrets). */
    isSet: boolean;
  }[];
}
