import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/finance/sync → {imported, updated, skipped}. "Sincronizar do
 * Asaas": pages ALL Asaas charges and upserts ours (status + settlement) —
 * what fixes a missed webhook or a NOT_RECORDED. A new one is only imported
 * when its externalReference is one of our rentals; the rest is `skipped`.
 * Can take a while (one Asaas page per 100 charges).
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(await container.billing.backfillCharges());
});
