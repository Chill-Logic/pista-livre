import { readFileSync } from "node:fs";
import { z } from "zod";

// Provider secrets (ASAAS_*, CLICKSIGN_*) hold `$` (Asaas keys are `$aact_…`),
// and every loader that interpolates corrupts them: docker compose `${}`/env_file
// AND Next's own `@next/env` (dotenv-expand) both expand `$…`. So we re-read the
// env files ourselves with a LITERAL parser and OVERRIDE just those keys with
// the raw value. Only keys present in a file are touched, so prod (real env
// vars, no file) is untouched and non-provider vars (e.g. container DATABASE_URL)
// are never overridden. Node-only (fs); env.ts is imported solely server-side.
function loadLiteralProviderSecrets(): void {
  // `.env` first, then `.env.local` (which wins). Compose never reads .env.local,
  // so putting the `$` secret there also stops compose from echoing it.
  for (const file of [".env", ".env.local"]) {
    let content: string;
    try {
      content = readFileSync(file, "utf8");
    } catch {
      continue; // absent — fine (e.g. Railway sets real env vars)
    }
    for (const line of content.split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!match || !/^(ASAAS_|CLICKSIGN_|INTER_)/.test(match[1])) continue;
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] = value;
    }
  }
}
loadLiteralProviderSecrets();

/**
 * Validated environment. Anything the app needs from the outside world is
 * declared and parsed here once, so the rest of the code reads typed config
 * instead of poking at process.env.
 */
const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().default(3000),
  // Web Push (notificações fora do sistema). Sem as duas chaves o push fica
  // desligado e o sininho segue funcionando. Gerar com `npx web-push
  // generate-vapid-keys`; o subject é um contato do remetente (mailto:/https:).
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  /**
   * Cloudflare Turnstile (anti-robô dos formulários públicos). Sem as duas, o
   * desafio fica desligado e o resto da proteção (limite, bloqueio, rede de
   * servidor) segue valendo. A chave do site vai ao webapp pelo GET dos forms.
   */
  TURNSTILE_SITE_KEY: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default("https://pistalivrelocacoes.com.br"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  // The gestão SPA (the OAuth consent screen of the MCP lives there). Same
  // default as next.config's redirects.
  SPA_GESTAO_URL: z.string().url().default("https://app.gestao.pistalivrelocacoes.com.br"),
  // The customer SPA: the public /quero-alugar and /questionario live there.
  SPA_CLIENTE_URL: z.string().url().default("https://app.cliente.pistalivrelocacoes.com.br"),
  // Where the SPA's build is served: the landing at "/" is its index.html
  // (with the published page's title/description) and its static files.
  SPA_LANDING_URL: z.string().url().default("https://pistalivre-webapp.vercel.app"),
  // Origens do SPA (pistalivre-webapp) liberadas no CORS de /api/v1/* e do
  // Socket.io — lista separada por vírgula. Default = o Vite em dev.
  WEBAPP_ORIGIN: z
    .string()
    .default("http://localhost:5173")
    .transform((v) =>
      v
        .split(",")
        .map((o) => o.trim().replace(/\/+$/, ""))
        .filter(Boolean),
    ),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  AUTH_SECRET: z.string().min(1, "AUTH_SECRET is required"),

  // Application-level field encryption (PII at rest: CPF/RG/CNH/pix key).
  // 32 bytes base64 (`openssl rand -base64 32`). Empty = passthrough (dev): the
  // FieldCipher stores plaintext, and reads accept both. Set it in prod.
  FIELD_ENCRYPTION_KEY: z.string().default(""),

  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default("uploads"),
  STORAGE_PUBLIC_BASE_URL: z.string().default("/api/files"),

  // S3-compatible storage (used when STORAGE_DRIVER=s3).
  S3_ENDPOINT: z.string().default(""),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().default(""),
  S3_ACCESS_KEY_ID: z.string().default(""),
  S3_SECRET_ACCESS_KEY: z.string().default(""),
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  ASAAS_API_URL: z.string().url().default("https://sandbox.asaas.com/api/v3"),
  ASAAS_API_KEY: z.string().default(""),
  ASAAS_WEBHOOK_TOKEN: z.string().default(""),
  // Serviço municipal p/ NF (code + name bastam — o Asaas resolve sem o id).
  // Varia por ambiente: sandbox usa item LC116 (15.03); prod usa o código
  // nacional unificado 150307. Defaults = sandbox São Gonçalo 15.03.
  ASAAS_MUNICIPAL_SERVICE_CODE: z.string().default("15.03"),
  ASAAS_MUNICIPAL_SERVICE_NAME: z
    .string()
    .default(
      "Locação e manutenção de cofres particulares, de terminais eletrônicos, de terminais de atendimento e de bens e equipamentos em geral.",
    ),

  CLICKSIGN_API_URL: z.string().url().default("https://sandbox.clicksign.com"),
  CLICKSIGN_API_TOKEN: z.string().default(""),
  CLICKSIGN_WEBHOOK_SECRET: z.string().default(""),

  // Banco Inter (CDPJ) — mTLS + OAuth. The real config path is the DB Integration
  // (cifrado), since the PEM cert/key are multi-line and awkward in env vars; the
  // env fallbacks below cover only the scalar fields for a bootstrap/dev setup.
  INTER_BASE_URL: z
    .string()
    .url()
    .default("https://cdpj-sandbox.partners.uatinter.co"),
  INTER_CLIENT_ID: z.string().default(""),
  INTER_CLIENT_SECRET: z.string().default(""),
  INTER_SCOPES: z.string().default(""),
  INTER_CERTIFICATE: z.string().default(""),
  INTER_PRIVATE_KEY: z.string().default(""),
  INTER_CONTA_CORRENTE: z.string().default(""),
  // Chave pix da conta Inter que recebe (p/ o webhook de pix RECEBIDO).
  INTER_PIX_RECEIVING_KEY: z.string().default(""),

  // A IA (personalização de contrato/proposta) não usa mais env: provedor,
  // modelo e chave ficam em Empresa › Integrações (cifrados no banco).
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const env = loadEnv();
