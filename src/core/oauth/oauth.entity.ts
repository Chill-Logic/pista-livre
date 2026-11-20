export type OAuthClientKind = "oauth" | "service";

/**
 * An app that uses the AI on someone's behalf. `oauth`: registered to use the MCP
 * server (public client: PKCE, no secret), one person per grant. `service`: an
 * interface created by the admin (the WhatsApp bot) that holds a token and acts as
 * whoever is talking to it, identified by their phone.
 */
export interface OAuthClient {
  id: string;
  name: string;
  redirectUris: string[];
  blocked: boolean;
  kind: OAuthClientKind;
  createdAt: Date;
  lastUsedAt: Date | null;
}

/** One person's authorization of one app. */
export interface OAuthGrant {
  id: string;
  clientId: string;
  userId: string;
  scope: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export interface OAuthGrantView extends OAuthGrant {
  clientName: string;
  clientBlocked: boolean;
  userName: string | null;
}

export interface OAuthClientView extends OAuthClient {
  grants: OAuthGrantView[];
}

/** Who an access token speaks for. */
export interface OAuthPrincipal {
  userId: string;
  clientId: string;
  grantId: string;
  scope: string;
}

export interface OAuthTokenPair {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

/** The only scope today: the person's AI tools, through MCP. */
export const MCP_SCOPE = "mcp:tools";
