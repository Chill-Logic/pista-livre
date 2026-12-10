import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { fulfillAction } from "@/lib/ai-tools/actions";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";

export const OPTIONS = preflight;

/**
 * POST /api/v1/ai/actions/:id/fulfilled {recordId} → {id, tool, summary,
 * result}. The person saved the proposal through the system's form
 * ("Preencher na tela") and `recordId` is what it created: the action can't be
 * confirmed again, and the tool finishes what the form doesn't (a customer's
 * CNH and the chat's files). Only who asked, only while pending. Audited.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const recordId = typeof body.recordId === "string" ? body.recordId.trim() : "";
  if (!recordId) throw new ValidationError("Informe o registro criado", { recordId: "Obrigatório" });
  const tools = await container.aiPermissions.effectiveTools(staff.id, staff.role, "chat");
  const result = await fulfillAction(
    id,
    recordId,
    { channel: "chat", userId: staff.id, clientId: null, allowed: new Set(tools.map((t) => t.name)) },
    requestMeta(req),
  );
  return NextResponse.json(result);
});
