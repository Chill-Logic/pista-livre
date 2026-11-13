import { NextResponse } from "next/server";
import type { AiChannel } from "@/core/ai-tools/ai-tool.entity";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { confirmAction } from "@/lib/ai-tools/actions";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";

export const OPTIONS = preflight;

/**
 * POST /api/v1/ai/actions/:id/confirm → {id, tool, summary, result}. Runs a
 * write the AI proposed: the chat's "Confirmar" button, or the "Ações da IA"
 * screen — which also confirms what the person asked through the MCP (by
 * their login, instead of the token). Only who asked, once, within 10 min,
 * with the tool still granted to them on that channel; 422 otherwise. Audited.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const row = await prisma.aiPendingAction.findUnique({ where: { id }, select: { channel: true, userId: true } });
  // Not theirs = the same "not found" confirmAction gives (and audits).
  const channel: AiChannel = row?.userId === staff.id && row.channel === "mcp" ? "mcp" : "chat";
  const tools = await container.aiPermissions.effectiveTools(staff.id, staff.role, channel);
  const done = await confirmAction(
    { id },
    { channel, userId: staff.id, clientId: null, allowed: new Set(tools.map((t) => t.name)) },
    requestMeta(req),
    { fromScreen: channel === "mcp" },
  );
  return NextResponse.json(done);
});
