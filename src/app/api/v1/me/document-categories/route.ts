import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";

export const OPTIONS = preflight;

// Only the owners the customer can attach to.
const PORTAL_OWNERS = ["MAINTENANCE", "REIMBURSEMENT"] as const;

/** GET /api/v1/me/document-categories?ownerType=MAINTENANCE|REIMBURSEMENT → { items: [{id, name, slug}] }. */
export const GET = apiRoute(async (req) => {
  await requireBearerCustomer(req);
  const ownerType = new URL(req.url).searchParams.get("ownerType") ?? "";
  if (!(PORTAL_OWNERS as readonly string[]).includes(ownerType)) {
    throw new ValidationError("Dados inválidos", { ownerType: "Tipo de dono inválido" });
  }
  const items = await container.documentCategories.listForOwner(
    ownerType as (typeof PORTAL_OWNERS)[number],
  );
  return NextResponse.json({ items: items.map((c) => ({ id: c.id, name: c.name, slug: c.slug })) });
});
