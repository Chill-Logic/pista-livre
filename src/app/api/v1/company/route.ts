import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { companyView } from "./company-view";

export const OPTIONS = preflight;

/** GET /api/v1/company → the operating company (see company-view.ts). */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(await companyView());
});

const nullable = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * PUT /api/v1/company {document (CNPJ, numeric or the new alphanumeric),
 * legalName, tradeName, representative?, email?, phone?, pixKey?, whatsapp? (digits
 * with country code — the questionnaire's hand-off), address{line, number,
 * complement, neighborhood, city, state, zip}} → the GET body. Replaces; core
 * validation → 422 with `fields`.
 */
export const PUT = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const b = (await readJsonBody(req)) as Record<string, unknown>;
  const a = (b.address ?? {}) as Record<string, unknown>;
  const current = await container.company.getCurrent();
  await container.company.update(current.id, {
    document: String(b.document ?? ""),
    legalName: String(b.legalName ?? ""),
    tradeName: String(b.tradeName ?? ""),
    representative: nullable(b.representative),
    email: nullable(b.email),
    phone: nullable(b.phone),
    whatsapp: nullable(b.whatsapp),
    pixKey: nullable(b.pixKey),
    addressLine: nullable(a.line),
    addressNumber: nullable(a.number),
    neighborhood: nullable(a.neighborhood),
    complement: nullable(a.complement),
    city: nullable(a.city),
    state: nullable(a.state),
    zip: nullable(a.zip),
  });
  return NextResponse.json(await companyView());
});
