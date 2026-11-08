import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const WEBHOOK_PATH = "/api/webhooks/inter";

/** GET /api/v1/company/integrations/inter/webhook → {url|null}: the callback currently registered at the Inter. */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const { url } = await container.bankProvider.getRegisteredWebhook();
  return NextResponse.json({ url: url ?? null });
});

/**
 * POST /api/v1/company/integrations/inter/webhook {url (https, public)} →
 * {transferUrl, pixInUrl|null}. Registers OUR callbacks at the Inter (inbound
 * notifications only — nothing moves money). The route path is appended when
 * only the domain is given; pix-in registers `<url>/pix` and is skipped (null)
 * without a receiving pix key or the webhook.write scope. Not https → 422.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const raw = String(body.url ?? "").trim();
  if (!/^https:\/\//i.test(raw)) {
    const m = "Informe uma URL https pública para o webhook.";
    throw new ValidationError(m, { url: m });
  }
  const base = raw.replace(/\/+$/, "");
  const url = base.endsWith(WEBHOOK_PATH) ? base : `${base}${WEBHOOK_PATH}`;
  const out = await container.bankProvider.registerTransferWebhook(url);
  const pixIn = await container.bankProvider.registerPixInWebhook(`${url}/pix`);
  return NextResponse.json({ transferUrl: out.url, pixInUrl: pixIn.url ?? null });
});
