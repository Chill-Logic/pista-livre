import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/company/integrations → {items[{provider, label, hint, configured,
 * active, fields[{key, label, secret, required, placeholder, multiline,
 * options[{value,label}], file, accept, help, value, isSet}]}]}. The catalog +
 * what's stored, to render the form per provider. A SECRET field always comes
 * with `value: ""` and only `isSet` says whether it's stored — secrets never
 * leave the server.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json({ items: await container.integrations.listForCurrentCompany() });
});
