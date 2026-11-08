import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** GET /api/v1/me/profile → {name, email, document (CPF), phone} — the customer's own record (read-only). */
export const GET = apiRoute(async (req) => {
  const me = await requireBearerCustomer(req);
  const c = await container.customers.getById(me.id);
  return NextResponse.json({ name: c.name, email: c.email, document: c.document, phone: c.phone });
});
