import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";
import { requireAdmin } from "../../ai-admin";

export const OPTIONS = preflight;

/** PATCH /api/v1/ai/clients/:id {blocked} → {items}. Blocks the whole app at once. ADMIN only. Audited. */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as { blocked?: unknown };
  const blocked = body.blocked === true;
  await container.oauth.setClientBlocked(id, blocked);
  await container.aiPermissions.audit({
    channel: "admin", method: blocked ? "client.block" : "client.unblock", userId: admin.id, clientId: id,
    ...requestMeta(req), ok: true,
  });
  return NextResponse.json({ items: await container.oauth.listClients() });
});
