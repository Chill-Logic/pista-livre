import { container } from "@/infra/container";
import { readJsonBody } from "@/lib/read-json-body";
import { oauthErrorResponse, oauthJson, openPreflight, requestMeta } from "@/lib/oauth/http";

export const OPTIONS = openPreflight;

/**
 * POST /api/oauth/register — RFC 7591 dynamic client registration (what
 * Claude, ChatGPT and other MCP clients do on their own). Public client: no
 * secret, PKCE required. Audited.
 */
export async function POST(req: Request) {
  const started = Date.now();
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  try {
    const client = await container.oauth.registerClient(body);
    const response = {
      client_id: client.id,
      client_name: client.name,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    };
    await container.aiPermissions.audit({
      channel: "oauth", method: "register", clientId: client.id, ...requestMeta(req),
      input: body, output: response, ok: true, durationMs: Date.now() - started,
    });
    return oauthJson(response, 201);
  } catch (error) {
    await container.aiPermissions.audit({
      channel: "oauth", method: "register", ...requestMeta(req),
      input: body, ok: false, error: String((error as Error).message), durationMs: Date.now() - started,
    });
    return oauthErrorResponse(error);
  }
}
