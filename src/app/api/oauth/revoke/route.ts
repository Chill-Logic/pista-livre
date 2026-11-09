import { container } from "@/infra/container";
import { oauthJson, openPreflight, readParams, requestMeta } from "@/lib/oauth/http";

export const OPTIONS = openPreflight;

/** POST /api/oauth/revoke — RFC 7009: always 200, even for an unknown token. Audited. */
export async function POST(req: Request) {
  const params = await readParams(req);
  if (params.token) await container.oauth.revokeToken(params.token);
  await container.aiPermissions.audit({
    channel: "oauth", method: "token.revoke", clientId: params.client_id || null, ...requestMeta(req),
    input: { token_type_hint: params.token_type_hint ?? null }, ok: true,
  });
  return oauthJson({});
}
