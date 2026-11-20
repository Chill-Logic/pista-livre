import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";
import { requireAdmin } from "../../../ai-admin";

export const OPTIONS = preflight;

/**
 * POST /api/v1/ai/clients/:id/secret → {token}. A new token for a SERVICE app; the
 * old one stops working at once (leaked token, or a new bridge). ADMIN only.
 * Audited (without the token).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin(req);
  const { id } = await params;
  const token = await container.oauth.rotateServiceSecret(id);
  await container.aiPermissions.audit({
    channel: "admin", method: "client.rotate_secret", userId: admin.id, clientId: id, ...requestMeta(req), ok: true,
  });
  return NextResponse.json({ token });
});
