import { NextResponse } from "next/server";
import { normalizePageQuery } from "@/core/shared/pagination";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireAdmin } from "../ai-admin";

export const OPTIONS = preflight;

const date = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00-03:00`) : undefined);

/**
 * GET /api/v1/ai/audit?channel=chat|mcp|oauth|admin&userId=&clientId=&tool=&ok=true|false
 * &de=YYYY-MM-DD&ate=YYYY-MM-DD&page=&pageSize= → {items[{id, createdAt, channel, method,
 * tool, userId, userName, clientId, clientName, grantId, ip, userAgent, input,
 * output, ok, error, durationMs}], total, page, pageSize}, newest first. ADMIN only.
 */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req);
  const q = new URL(req.url).searchParams;
  const { page, pageSize } = normalizePageQuery({
    page: Number(q.get("page")) || undefined,
    pageSize: Number(q.get("pageSize")) || undefined,
  });
  const to = date(q.get("ate"));
  const result = await container.aiPermissions.listAudit(
    {
      channel: q.get("channel") || undefined,
      userId: q.get("userId") || undefined,
      clientId: q.get("clientId") || undefined,
      tool: q.get("tool") || undefined,
      ok: q.get("ok") === "true" ? true : q.get("ok") === "false" ? false : undefined,
      from: date(q.get("de")),
      to: to ? new Date(to.getTime() + 24 * 60 * 60 * 1000) : undefined,
    },
    page,
    pageSize,
  );
  return NextResponse.json({ ...result, page, pageSize });
});
