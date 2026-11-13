import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import type { Document } from "@/core/documents/document.entity";
import { prisma } from "@/infra/db/prisma";
import { aiToolInfos } from "@/lib/ai-tools/catalog";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** How far back the "decided" list goes. */
const RECENT_DAYS = 7;
const RECENT_LIMIT = 30;

type Row = Prisma.AiPendingActionGetPayload<object>;

/** The files a proposal carries (`payload.files[].id`, as the write tools build it). */
function fileIds(payload: unknown): string[] {
  const files = (payload as { files?: unknown } | null)?.files;
  return Array.isArray(files)
    ? files.map((f) => (f as { id?: unknown })?.id).filter((id): id is string => typeof id === "string")
    : [];
}

/**
 * GET /api/v1/ai/actions → {pending[], recent[]}: the writes the AI proposed
 * FOR THIS PERSON (chat or MCP) — what's waiting for their "sim" and what was
 * decided in the last 7 days. Each: {id, tool, toolTitle, channel, app,
 * summary, details, status (PENDING|RUNNING|DONE|FAILED|CANCELLED|EXPIRED),
 * error, result, createdAt, expiresAt, decidedAt, files[document]}. Confirm
 * with POST /ai/actions/:id/confirm (works for MCP proposals too, by login),
 * cancel with POST /ai/actions/:id/cancel.
 */
export const GET = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const now = new Date();
  const since = new Date(now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000);
  const [pendingRows, recentRows] = await Promise.all([
    prisma.aiPendingAction.findMany({
      where: { userId: staff.id, status: "PENDING", expiresAt: { gt: now } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.aiPendingAction.findMany({
      where: {
        userId: staff.id,
        createdAt: { gte: since },
        OR: [{ status: { not: "PENDING" } }, { expiresAt: { lte: now } }],
      },
      orderBy: { createdAt: "desc" },
      take: RECENT_LIMIT,
    }),
  ]);
  const rows = [...pendingRows, ...recentRows];

  const titles = new Map(aiToolInfos().map((t) => [t.name, t.title]));
  const clientIds = [...new Set(rows.map((r) => r.clientId).filter((id): id is string => !!id))];
  const ids = [...new Set(rows.flatMap((r) => fileIds(r.payload)))];
  const [clients, docs] = await Promise.all([
    clientIds.length ? prisma.oAuthClient.findMany({ where: { id: { in: clientIds } }, select: { id: true, name: true } }) : [],
    ids.length ? prisma.document.findMany({ where: { id: { in: ids } }, include: { category: true } }) : [],
  ]);
  const appName = new Map(clients.map((c) => [c.id, c.name]));
  const docById = new Map(docs.map((d) => [d.id, d]));

  const view = (r: Row) => ({
    id: r.id,
    tool: r.tool,
    toolTitle: titles.get(r.tool) ?? r.tool,
    channel: r.channel,
    app: r.clientId ? (appName.get(r.clientId) ?? null) : null,
    summary: r.summary,
    details: r.details,
    status: r.status === "PENDING" && r.expiresAt <= now ? "EXPIRED" : r.status,
    error: r.error,
    result: r.result,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    decidedAt: r.decidedAt,
    files: fileIds(r.payload)
      .map((id) => docById.get(id))
      .filter((d): d is NonNullable<typeof d> => !!d)
      .map((d) => toDocumentDto(d as unknown as Document)),
  });

  return NextResponse.json({ pending: pendingRows.map(view), recent: recentRows.map(view) });
});
