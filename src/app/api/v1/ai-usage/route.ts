import { NextResponse } from "next/server";
import { normalizePageQuery } from "@/core/shared/pagination";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { adminMonth } from "./ai-usage-access";

export const OPTIONS = preflight;

/**
 * GET /api/v1/ai-usage?month=YYYY-MM&page=&pageSize= → {items[{id, createdAt,
 * sessionType, originType, originId, userId, userName, provider, model,
 * inputTokens, outputTokens, cacheReadTokens, cacheCreationTokens, costUsd,
 * requestId}], total, page, pageSize}, newest first. ADMIN only (403).
 */
export const GET = apiRoute(async (req) => {
  const month = await adminMonth(req);
  const url = new URL(req.url);
  const { page, pageSize } = normalizePageQuery({
    page: Number(url.searchParams.get("page")) || undefined,
    pageSize: Number(url.searchParams.get("pageSize")) || undefined,
  });
  const result = await container.aiUsage.list(month, page, pageSize);
  return NextResponse.json({ ...result, page, pageSize });
});
