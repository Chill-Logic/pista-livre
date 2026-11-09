import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { adminMonth } from "../ai-usage-access";

export const OPTIONS = preflight;

/**
 * GET /api/v1/ai-usage/summary?month=YYYY-MM (default: this month, Brasília)
 * → {month, totals{calls, costUsd, inputTokens, outputTokens, cacheReadTokens,
 * cacheCreationTokens}, bySession[{key, label, calls, costUsd}], byModel[…
 * label = provider], byUser[… key = userId, label = name], months[{month,
 * calls, costUsd}] (last 6, oldest first)}. Costs in USD, computed when each
 * call was recorded. ADMIN only (403).
 */
export const GET = apiRoute(async (req) => {
  const month = await adminMonth(req);
  return NextResponse.json(await container.aiUsage.summary(month));
});
