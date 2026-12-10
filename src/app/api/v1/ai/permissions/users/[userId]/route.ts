import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";
import { requireAdmin } from "../../../ai-admin";

export const OPTIONS = preflight;

const names = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === "string") : []);

/**
 * PUT /api/v1/ai/permissions/users/:userId {allow[], deny[]} → the overview.
 * Adjusts one person over their role's default. ADMIN only. Audited.
 */
export const PUT = apiRoute<{ params: Promise<{ userId: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin(req);
  const { userId } = await params;
  const body = (await readJsonBody(req)) as { allow?: unknown; deny?: unknown };
  const overrides = { allow: names(body.allow), deny: names(body.deny) };
  await container.aiPermissions.setUserOverrides(userId, overrides, admin.id);
  await container.aiPermissions.audit({
    channel: "admin", method: "permissions.user", userId: admin.id, ...requestMeta(req),
    input: { targetUserId: userId, ...overrides }, ok: true,
  });
  return NextResponse.json(await container.aiPermissions.overview());
});
