import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { MCP_URL } from "../ai-admin";

export const OPTIONS = preflight;

/**
 * GET /api/v1/ai/me → {mcpUrl, aiEnabled, chatTools[{name, title, kind}],
 * mcpTools[…], grants[{id, clientId, clientName, clientBlocked, createdAt,
 * lastUsedAt, revokedAt}]} — the Integrações page and the chat's gate: what
 * this person may use, and the apps they authorized (revoke with
 * DELETE /ai/grants/:id). Any staff.
 */
export const GET = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const [chat, mcp, grants, config] = await Promise.all([
    container.aiPermissions.effectiveTools(staff.id, staff.role, "chat"),
    container.aiPermissions.effectiveTools(staff.id, staff.role, "mcp"),
    container.oauth.listMyGrants(staff.id),
    container.resolveAiConfig(),
  ]);
  const brief = (t: { name: string; title: string; kind: string }) => ({ name: t.name, title: t.title, kind: t.kind });
  return NextResponse.json({
    mcpUrl: MCP_URL,
    aiEnabled: config !== null,
    chatTools: chat.map(brief),
    mcpTools: mcp.map(brief),
    grants: grants.map((g) => ({
      id: g.id,
      clientId: g.clientId,
      clientName: g.clientName,
      clientBlocked: g.clientBlocked,
      createdAt: g.createdAt,
      lastUsedAt: g.lastUsedAt,
      revokedAt: g.revokedAt,
    })),
  });
});
