import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const WEBHOOK_PATH = "/api/webhooks/inter";

/**
 * GET /api/v1/company/integrations/inter/webhook → {url|null, hasKey}: the
 * pix-RECEIVED callback registered at the Inter for the receiving key (the one
 * that matters — the system never sends pix, so the banking "pix-pagamento"
 * webhook is not asked anymore). hasKey false = no receiving key configured.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const { url, hasKey } = await container.bankProvider.getPixInWebhook();
  return NextResponse.json({ url: url ?? null, hasKey });
});

/**
 * POST /api/v1/company/integrations/inter/webhook {url (https, public)} →
 * {pixInUrl, transferUrl: null}. Registers the pix-RECEIVED callback
 * (`<url>/pix`) for the receiving key. The route path is appended when only the
 * domain is given. Not https or no receiving key → 422. The banking
 * "pix-pagamento" webhook is no longer registered: nothing leaves through the
 * system, and its failure used to stop the pix one from being registered.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const raw = String(body.url ?? "").trim();
  if (!/^https:\/\//i.test(raw)) {
    const m = "Informe uma URL https pública para o webhook.";
    throw new ValidationError(m, { url: m });
  }
  const base = raw.replace(/\/+$/, "");
  const url = base.endsWith(WEBHOOK_PATH) ? base : `${base}${WEBHOOK_PATH}`;
  const pixIn = await container.bankProvider.registerPixInWebhook(`${url}/pix`);
  if (!pixIn.url) {
    throw new ValidationError(
      "Falta a chave pix de recebimento nas configurações do Inter: o webhook de pix recebido é por chave.",
    );
  }
  return NextResponse.json({ pixInUrl: pixIn.url, transferUrl: null });
});
