import { authorizationServerMetadata, oauthJson, openPreflight } from "@/lib/oauth/http";

export const OPTIONS = openPreflight;

/** GET /.well-known/oauth-authorization-server — RFC 8414 discovery. */
export function GET() {
  return oauthJson(authorizationServerMetadata());
}
