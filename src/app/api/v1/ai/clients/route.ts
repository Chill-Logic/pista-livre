import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";
import { requireAdmin } from "../ai-admin";

export const OPTIONS = preflight;

/**
 * GET /api/v1/ai/clients → {items[{id, name, kind, redirectUris, blocked, createdAt,
 * lastUsedAt, grants[{id, userId, userName, createdAt, lastUsedAt, revokedAt}]}]}.
 * Every app connected to the MCP and who authorized it. ADMIN only.
 */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req);
  return NextResponse.json({ items: await container.oauth.listClients() });
});

/**
 * POST /api/v1/ai/clients {name} → {client, token}. Creates a SERVICE app (an
 * interface like the WhatsApp bot) that uses the AI chat as whoever talks to it,
 * identified by their phone. The token is returned ONCE (only its hash is kept).
 * ADMIN only. Audited (without the token).
 */
export const POST = apiRoute(async (req) => {
  const admin = await requireAdmin(req);
  const body = (await readJsonBody(req)) as { name?: unknown };
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  if (!name) throw new ValidationError("Dê um nome ao aplicativo", { name: "Dê um nome ao aplicativo" });
  const { client, token } = await container.oauth.createServiceClient(name);
  await container.aiPermissions.audit({
    channel: "admin", method: "client.create_service", userId: admin.id, clientId: client.id,
    ...requestMeta(req), input: { name }, ok: true,
  });
  return NextResponse.json({ client, token }, { status: 201 });
});
