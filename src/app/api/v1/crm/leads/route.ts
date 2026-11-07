import { NextResponse } from "next/server";
import { z } from "zod";
import { LEAD_STATUSES } from "@/core/crm/lead.entity";
import { container } from "@/infra/container";
import {
  apiRoute,
  matchesSearch,
  pageOf,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import { leadSource, toLeadListDto } from "../lead-dto";

export const OPTIONS = preflight;

const querySchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  source: z.string().trim().min(1).optional(),
  test: z.enum(["real", "test", "all"]).default("real"),
});

/**
 * GET /api/v1/crm/leads?q=&status=&source=&test=real|test|all&page=&pageSize=
 * → paged leads, newest first. `source` is the first-touch origin ("direto"
 * when none); sandbox leads (`isTest`) are out unless `test=test|all`.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const query = parseQuery(querySchema, {
    status: url.searchParams.get("status") || undefined,
    source: url.searchParams.get("source") || undefined,
    test: url.searchParams.get("test") || undefined,
  });
  const q = url.searchParams.get("q")?.trim() || undefined;

  const leads = (await container.crm.listLeads()).filter(
    (l) =>
      (query.test === "all" || l.isTest === (query.test === "test")) &&
      (!query.status || l.status === query.status) &&
      (!query.source || leadSource(l) === query.source) &&
      matchesSearch(q, l.name, l.phone, l.email),
  );

  const page = pageOf(leads, url);
  return NextResponse.json({ ...page, items: page.items.map(toLeadListDto) });
});
