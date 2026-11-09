import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { confirmAction } from "@/lib/ai-tools/actions";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";

export const OPTIONS = preflight;

/**
 * POST /api/v1/ai/actions/:id/confirm → {id, tool, summary, result}. Runs a
 * write the chat proposed (the "Confirmar" button): only who asked, once,
 * within 10 min, with the tool still granted to them; 422 otherwise. Audited.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const tools = await container.aiPermissions.effectiveTools(staff.id, staff.role, "chat");
  const done = await confirmAction(
    { id },
    { channel: "chat", userId: staff.id, clientId: null, allowed: new Set(tools.map((t) => t.name)) },
    requestMeta(req),
  );
  return NextResponse.json(done);
});
