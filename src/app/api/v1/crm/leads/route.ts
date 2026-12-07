import { ValidationError } from "@/core/shared/errors";
import { NextResponse } from "next/server";
import { z } from "zod";
import { staffLeadOrigin } from "@/core/crm/channel-presets";
import { LEAD_STATUSES } from "@/core/crm/lead.entity";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import {
  apiRoute,
  matchesSearch,
  pageOf,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import { leadDetail } from "../lead-detail";
import { leadSource, toLeadListDto } from "../lead-dto";
import { fieldError, readJson } from "../lead-write";

export const OPTIONS = preflight;

const querySchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  source: z.string().trim().min(1).optional(),
  test: z.enum(["real", "test", "all"]).default("real"),
  quality: z.enum(["SUSPECT", "ATTENTION", "OK", "FLAGGED"]).optional(),
});

/**
 * GET /api/v1/crm/leads?q=&status=&source=&test=real|test|all&quality=&page=&pageSize=
 * → paged leads, newest first. Each carries `quality {score, level, flags}`;
 * `quality=SUSPECT|ATTENTION|OK|FLAGGED` (FLAGGED = not OK) filters by it. `source` is the first-touch origin ("direto"
 * when none); sandbox leads (`isTest`) are out unless `test=test|all`.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const query = parseQuery(querySchema, {
    status: url.searchParams.get("status") || undefined,
    source: url.searchParams.get("source") || undefined,
    test: url.searchParams.get("test") || undefined,
    quality: url.searchParams.get("quality")?.toUpperCase() || undefined,
  });
  const q = url.searchParams.get("q")?.trim() || undefined;

  const all = await container.crm.listLeads();
  const quality = await container.leadSignals.assess(all);
  const level = (id: string) => quality.get(id)?.level;
  const leads = all.filter(
    (l) =>
      (query.test === "all" || l.isTest === (query.test === "test")) &&
      (!query.quality ||
        (query.quality === "FLAGGED" ? level(l.id) !== "OK" : level(l.id) === query.quality)) &&
      (!query.status || l.status === query.status) &&
      (!query.source || leadSource(l) === query.source) &&
      matchesSearch(q, l.name, l.phone, l.email),
  );

  const page = pageOf(leads, url);
  return NextResponse.json({
    ...page,
    items: page.items.map((l) => toLeadListDto(l, quality.get(l.id))),
  });
});

/**
 * POST /api/v1/crm/leads {name, phone, email?, desiredModelId?,
 * desiredVehicle?, origin, note?} → 201 + detail. OUTBOUND lead created by the
 * staff: `origin` (GET /crm/options → origins) becomes the attribution, so it
 * shows in the funnel by source with the inbound ones.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = await readJson(req);
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
  // Same checks as the core, said per field (the core only gives a message).
  if (str("name").trim().length < 2) fieldError("name", "Informe o nome");
  if (str("phone").replace(/\D/g, "").length < 10) {
    fieldError("phone", "Informe um telefone válido com DDD");
  }
  if (!staffLeadOrigin(str("origin"))) fieldError("origin", "Escolha a origem do lead");
  const desiredModelId = str("desiredModelId") || null;
  if (desiredModelId) {
    const model = await prisma.model.findUnique({ where: { id: desiredModelId }, select: { id: true } });
    if (!model) fieldError("desiredModelId", "Modelo não encontrado");
  }
  const lead = await container.crm.createStaffLead(
    {
      name: str("name"),
      phone: str("phone"),
      email: str("email"),
      desiredModelId,
      desiredVehicle: str("desiredVehicle") || null,
      origin: str("origin"),
      note: str("note"),
    },
    staff.id,
  );
  return NextResponse.json(await leadDetail(lead.id), { status: 201 });
});

/**
 * DELETE /api/v1/crm/leads?test=true → {deleted}. Wipes EVERY test lead
 * (sandbox), their attachments included. `test=true` is mandatory — there's no
 * bulk delete of real leads.
 */
export const DELETE = apiRoute(async (req) => {
  await requireBearerStaff(req);
  if (new URL(req.url).searchParams.get("test") !== "true") {
    throw new ValidationError("Só é possível apagar em lote os leads de teste (?test=true)");
  }
  return NextResponse.json({ deleted: await container.crm.deleteTestLeads() });
});
