import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/maintenances/providers → { items: string[] }: the workshops
 * already used, for the creatable "Oficina / prestador" combobox (same source
 * as the gestão's maintenance form).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json({ items: await container.maintenances.distinctProviders() });
});
