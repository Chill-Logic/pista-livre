import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { isOAuthError } from "@/core/oauth/oauth.service";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readAuthorizeParams } from "@/lib/oauth/authorize-params";
import { requestMeta } from "@/lib/oauth/http";

export const OPTIONS = preflight;

/** The OAuth request is checked again here: the SPA only relays it. */
async function checked(params: ReturnType<typeof readAuthorizeParams>) {
  try {
    return await container.oauth.checkAuthorize(params);
  } catch (error) {
    if (isOAuthError(error)) throw new ValidationError(error.description);
    throw error;
  }
}

/**
 * GET /api/v1/oauth/consent?<the /authorize query> → {client{id, name,
 * redirectHost}, tools[{name, title, kind}]} — what the consent screen shows:
 * the app asking and the tools it would use IN THE PERSON'S NAME (theirs).
 */
export const GET = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const params = readAuthorizeParams(new URL(req.url).searchParams);
  const client = await checked(params);
  const tools = await container.aiPermissions.effectiveTools(staff.id, staff.role, "mcp");
  return NextResponse.json({
    client: { id: client.id, name: client.name, redirectHost: new URL(params.redirectUri).host },
    tools: tools.map((t) => ({ name: t.name, title: t.title, kind: t.kind })),
  });
});

/**
 * POST /api/v1/oauth/consent {…the /authorize query, decision: approve|deny}
 * → {redirectTo}: the app's redirect with the one-time code (or the refusal).
 * The SPA navigates there. Audited.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const params = readAuthorizeParams(body);
  const client = await checked(params);
  const approve = body.decision === "approve";
  const redirectTo = approve
    ? await container.oauth.approve(staff.id, params)
    : await container.oauth.deny(params);
  await container.aiPermissions.audit({
    channel: "oauth",
    method: approve ? "consent.approve" : "consent.deny",
    userId: staff.id,
    clientId: client.id,
    ...requestMeta(req),
    input: { client: client.name, redirect_uri: params.redirectUri, scope: params.scope },
    ok: true,
  });
  return NextResponse.json({ redirectTo });
});
