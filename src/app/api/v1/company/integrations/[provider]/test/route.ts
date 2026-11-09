import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/company/integrations/:provider/test → {ok: true, message}.
 * Hits the provider LIVE with the stored credentials — Clicksign (reads 1
 * envelope: separates wrong token / API user not set / missing credential) and
 * Inter (mTLS + OAuth round-trip: token type, expiry, granted scopes) and the
 * AI (one tiny completion with the saved provider/model/key). Other
 * providers → 422. Provider refusing → 502 (or 422) with its message.
 */
export const POST = apiRoute<{ params: Promise<{ provider: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { provider } = await params;
    if (provider === "clicksign") {
      const { items } = await container.signatureReader.listEnvelopes({ pageSize: 1 });
      return NextResponse.json({
        ok: true,
        message: `Conexão OK — a API respondeu${
          items.length ? " e já há envelopes na conta." : " (nenhum envelope na conta ainda)."
        }`,
      });
    }
    if (provider === "inter") {
      const info = await container.bankProvider.testConnection();
      const scopes = info.scopes.length ? info.scopes.join(", ") : "(nenhum)";
      return NextResponse.json({
        ok: true,
        message: `Conexão OK — token ${info.tokenType}, expira em ~${Math.round(info.expiresIn / 60)} min. Scopes concedidos: ${scopes}.`,
      });
    }
    if (provider === "ai") {
      // One tiny call with the saved provider/model/key.
      return NextResponse.json({ ok: true, message: await container.contractAssistant.testConnection({
          userId: staff.id,
          origin: { type: "INTEGRATION_TEST", id: null },
        }) });
    }
    throw new ValidationError("Teste de conexão indisponível para esta integração.");
  },
);
