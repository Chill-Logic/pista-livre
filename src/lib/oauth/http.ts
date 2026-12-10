import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { MCP_SCOPE } from "@/core/oauth/oauth.entity";
import { isOAuthError } from "@/core/oauth/oauth.service";
import { env } from "@/infra/config/env";

/** The backend's public origin: the OAuth issuer and the MCP resource's host. */
export const ISSUER = env.APP_URL.replace(/\/$/, "");
export const MCP_RESOURCE = `${ISSUER}/api/mcp`;
export const RESOURCE_METADATA_URL = `${ISSUER}/.well-known/oauth-protected-resource`;

/**
 * OAuth/MCP endpoints are called by outside apps (servers, desktop, browser
 * tools like the MCP Inspector): open CORS, no cookies involved — every call
 * carries its own token.
 */
export const OPEN_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

export function openPreflight(): Response {
  return new Response(null, { status: 204, headers: OPEN_CORS });
}

export function oauthJson(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...OPEN_CORS, "Cache-Control": "no-store", Pragma: "no-cache", ...headers },
  });
}

/** OAuthError → the spec's `{error, error_description}`; anything else → server_error. */
export function oauthErrorResponse(error: unknown): NextResponse {
  if (isOAuthError(error)) {
    return oauthJson({ error: error.error, error_description: error.description }, error.status);
  }
  console.error("[oauth]", error);
  return oauthJson({ error: "server_error", error_description: "Erro interno." }, 500);
}

/** Who is calling, for the audit. */
export function requestMeta(req: Request) {
  return {
    ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null,
    userAgent: req.headers.get("user-agent"),
  };
}

/** Form (application/x-www-form-urlencoded, the spec) or JSON body → flat strings. */
export async function readParams(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === "string" ? v : String(v ?? "")]));
  }
  const text = await req.text().catch(() => "");
  return Object.fromEntries(new URLSearchParams(text));
}

/** RFC 8414 metadata (also what MCP clients discover). */
export function authorizationServerMetadata() {
  return {
    issuer: ISSUER,
    authorization_endpoint: `${ISSUER}/api/oauth/authorize`,
    token_endpoint: `${ISSUER}/api/oauth/token`,
    registration_endpoint: `${ISSUER}/api/oauth/register`,
    revocation_endpoint: `${ISSUER}/api/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [MCP_SCOPE],
    authorization_response_iss_parameter_supported: false,
  };
}
