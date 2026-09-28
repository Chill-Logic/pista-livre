"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import { isDomainError } from "@/core/shared/errors";
import type { UpdateCompanyInput } from "@/core/companies/company.entity";

function nullable(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "").trim();
  return s || null;
}

export async function updateCompanyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("companyId") ?? "");
  const input: UpdateCompanyInput = {
    document: String(formData.get("document") ?? ""),
    legalName: String(formData.get("legalName") ?? ""),
    tradeName: String(formData.get("tradeName") ?? ""),
    representative: nullable(formData.get("representative")),
    email: nullable(formData.get("email")),
    phone: nullable(formData.get("phone")),
    whatsapp: nullable(formData.get("whatsapp")),
    addressLine: nullable(formData.get("addressLine")),
    addressNumber: nullable(formData.get("addressNumber")),
    neighborhood: nullable(formData.get("neighborhood")),
    complement: nullable(formData.get("complement")),
    city: nullable(formData.get("city")),
    state: nullable(formData.get("state")),
    zip: nullable(formData.get("zip")),
  };

  const result = await runAction(async () => {
    await assertStaff();
    await container.company.update(id, input);
  });

  if (result.ok) revalidatePath("/gestao/empresa");
  return result;
}

export interface IntegrationTestState extends ActionState {
  /** Human summary on success (token type, expiry, granted scopes). */
  message?: string;
}

/**
 * Verify a provider's credentials by hitting it live. For the Inter this means
 * an mTLS + OAuth token round-trip; on success we report the granted scopes and
 * the token lifetime so staff sees the app is wired end-to-end. Staff-only —
 * never relies on the route gate alone.
 */
export async function testIntegrationAction(
  _prev: IntegrationTestState,
  formData: FormData,
): Promise<IntegrationTestState> {
  const provider = String(formData.get("provider") ?? "");
  try {
    await assertStaff();

    // Clicksign: uma leitura barata (1 envelope) basta para separar os três
    // modos de falha que a gente de fato encontra — token de ambiente errado
    // (401), e-mail do usuário de API não configurado no painel (403) e
    // credencial ausente. Sem isso o operador só descobre ao tentar enviar.
    if (provider === "clicksign") {
      const { items } = await container.signatureReader.listEnvelopes({
        pageSize: 1,
      });
      return {
        ok: true,
        message: `Conexão OK — a API respondeu${
          items.length ? " e já há envelopes na conta." : " (nenhum envelope na conta ainda)."
        }`,
      };
    }

    if (provider !== "inter") {
      return { error: "Teste de conexão indisponível para esta integração." };
    }
    const info = await container.bankProvider.testConnection();
    const scopes = info.scopes.length ? info.scopes.join(", ") : "(nenhum)";
    const mins = Math.round(info.expiresIn / 60);
    return {
      ok: true,
      message: `Conexão OK — token ${info.tokenType}, expira em ~${mins} min. Scopes concedidos: ${scopes}.`,
    };
  } catch (error) {
    if (isDomainError(error)) return { error: error.message };
    throw error;
  }
}

/**
 * Register the Inter webhook callback (staff-only). Uses the URL from the form
 * (defaulting to `${APP_URL}/api/webhooks/inter`). The URL must be publicly
 * reachable — in dev/sandbox on localhost the Inter can't call back, so use the
 * "Sincronizar status" button on a reimbursement instead.
 */
export async function registerInterWebhookAction(
  _prev: IntegrationTestState,
  formData: FormData,
): Promise<IntegrationTestState> {
  const raw = String(formData.get("url") ?? "").trim();
  try {
    await assertStaff();
    if (!raw || !/^https:\/\//i.test(raw)) {
      return { error: "Informe uma URL https pública para o webhook." };
    }
    // The bank POSTs to the EXACT URL registered — so make sure our route path is
    // there even if staff pasted only the domain (a common mistake with tunnels).
    const WEBHOOK_PATH = "/api/webhooks/inter";
    const base = raw.replace(/\/+$/, "");
    const url = base.endsWith(WEBHOOK_PATH) ? base : `${base}${WEBHOOK_PATH}`;
    // Banking (pix-pagamento) — sempre; Pix recebido — só se houver chave.
    const out = await container.bankProvider.registerTransferWebhook(url);
    const pixIn = await container.bankProvider.registerPixInWebhook(`${url}/pix`);
    const message =
      `Webhook de pagamento registrado: ${out.url}` +
      (pixIn.url
        ? ` · recebimento: ${pixIn.url}`
        : " · recebimento: pulado (sem chave pix de recebimento configurada, ou escopo webhook.write)");
    return { ok: true, message };
  } catch (error) {
    if (isDomainError(error)) return { error: error.message };
    throw error;
  }
}

/** Show the callback URL currently registered at the Inter (staff-only). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function checkInterWebhookAction(_prev: IntegrationTestState, _formData: FormData): Promise<IntegrationTestState> {
  try {
    await assertStaff();
    const { url } = await container.bankProvider.getRegisteredWebhook();
    return {
      ok: true,
      message: url
        ? `Webhook registrado no Inter: ${url}`
        : "Nenhum webhook registrado no Inter ainda.",
    };
  } catch (error) {
    if (isDomainError(error)) return { error: error.message };
    throw error;
  }
}

export async function saveIntegrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const provider = String(formData.get("provider") ?? "");
  const active = formData.get("active") != null;

  const result = await runAction(async () => {
    await assertStaff();
    // Fields arrive as field_<key>. Three shapes: plain text/secret (one value),
    // checkbox groups (the key repeats — join with space), and file uploads
    // (a File — read as text; an empty File means "no new file", so we skip it
    // and IntegrationService.save keeps the stored value, like a blank secret).
    const values: Record<string, string> = {};
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("field_")) continue;
      const k = key.slice(6);
      if (value instanceof File) {
        if (value.size === 0) continue;
        values[k] = (await value.text()).trim();
        continue;
      }
      const str = String(value);
      values[k] = k in values ? `${values[k]} ${str}` : str;
    }
    await container.integrations.save(provider, values, active);
  });

  if (result.ok) revalidatePath("/gestao/empresa");
  return result;
}
