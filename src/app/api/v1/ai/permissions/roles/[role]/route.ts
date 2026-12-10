import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";
import { requireAdmin } from "../../../ai-admin";

export const OPTIONS = preflight;

/** PUT /api/v1/ai/permissions/roles/:role {tools[]} → the overview. ADMIN only. Audited. */
export const PUT = apiRoute<{ params: Promise<{ role: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin(req);
  const { role } = await params;
  const body = (await readJsonBody(req)) as { tools?: unknown };
  const tools = Array.isArray(body.tools) ? body.tools.filter((t): t is string => typeof t === "string") : [];
  await container.aiPermissions.setRoleTools(role, tools);
  await container.aiPermissions.audit({
    channel: "admin", method: "permissions.role", userId: admin.id, ...requestMeta(req),
    input: { role, tools }, ok: true,
  });
  return NextResponse.json(await container.aiPermissions.overview());
});
