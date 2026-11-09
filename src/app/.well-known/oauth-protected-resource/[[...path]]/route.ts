import { MCP_SCOPE } from "@/core/oauth/oauth.entity";
import { ISSUER, MCP_RESOURCE, oauthJson, openPreflight } from "@/lib/oauth/http";

export const OPTIONS = openPreflight;

/**
 * GET /.well-known/oauth-protected-resource[/api/mcp] — RFC 9728: where the MCP
 * server's tokens come from. Clients ask at the root or at the resource path.
 */
export function GET() {
  return oauthJson({
    resource: MCP_RESOURCE,
    authorization_servers: [ISSUER],
    scopes_supported: [MCP_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Pista Livre",
  });
}
