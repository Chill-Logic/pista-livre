import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireAdmin } from "../../ai-admin";

export const OPTIONS = preflight;

/** GET /api/v1/ai/audit/:id → one event, input and output in full. ADMIN only. */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireAdmin(req);
  const { id } = await params;
  return NextResponse.json(await container.aiPermissions.auditEntry(id));
});
