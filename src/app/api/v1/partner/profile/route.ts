import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** PATCH /api/v1/partner/profile {phone?, pixKey?} → {phone, pixKey}. The only thing the partner edits. */
export const PATCH = apiRoute(async (req) => {
  const session = await requireBearerPartner(req, { write: true });
  const body = await readJsonBody(req);
  const partner = await container.partners.updateProfile(session.id, body);
  return NextResponse.json({ phone: partner.phone, pixKey: partner.pixKey });
});
