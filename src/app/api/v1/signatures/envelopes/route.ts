import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/signatures/envelopes?status=&page=&pageSize= → {items[{externalId,
 * name, status, createdAt}], hasMore}. Envelopes at the provider NOT linked to
 * any request yet (contracts signed outside the system) — read-through.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const q = new URL(req.url).searchParams;
  return NextResponse.json(
    await container.signatureRequests.listUnlinkedEnvelopes({
      status: q.get("status") || undefined,
      page: Number(q.get("page")) || undefined,
      pageSize: Number(q.get("pageSize")) || undefined,
    }),
  );
});
