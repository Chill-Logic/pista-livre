import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ForbiddenError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/company/integrations/:provider {values: {<fieldKey>: string},
 * active} → {items} (the GET body). Saves the provider's config (encrypted at
 * rest), effective WITHOUT deploy. A SECRET left blank KEEPS the stored one
 * (no need to retype); non-secret fields are always taken from the body.
 * Checkbox groups: space-joined values; file fields: the file's TEXT content
 * (e.g. a PEM). Missing required → 422. ADMIN only (403): these are the keys
 * to the payment gateway — stricter than the gestão, which lets any staff.
 */
export const PUT = apiRoute<{ params: Promise<{ provider: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    if (staff.role !== "ADMIN") {
      throw new ForbiddenError("Só administradores alteram as integrações");
    }
    const { provider } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    if (!body.values || typeof body.values !== "object" || Array.isArray(body.values)) {
      throw new ValidationError("Dados inválidos", { values: "Envie os campos em `values`" });
    }
    const values = Object.fromEntries(
      Object.entries(body.values as Record<string, unknown>).map(([k, v]) => [
        k,
        Array.isArray(v) ? v.map(String).join(" ") : v == null ? "" : String(v),
      ]),
    );
    await container.integrations.save(provider, values, body.active !== false);
    return NextResponse.json({ items: await container.integrations.listForCurrentCompany() });
  },
);
