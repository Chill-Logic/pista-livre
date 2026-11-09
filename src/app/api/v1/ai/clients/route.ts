import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireAdmin } from "../ai-admin";

export const OPTIONS = preflight;

/**
 * GET /api/v1/ai/clients → {items[{id, name, redirectUris, blocked, createdAt,
 * lastUsedAt, grants[{id, userId, userName, createdAt, lastUsedAt, revokedAt}]}]}.
 * Every app connected to the MCP and who authorized it. ADMIN only.
 */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req);
  return NextResponse.json({ items: await container.oauth.listClients() });
});
