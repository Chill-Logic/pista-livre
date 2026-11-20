import type { OAuthClient, OAuthClientView, OAuthGrant, OAuthGrantView } from "./oauth.entity";

export interface OAuthRepository {
  createClient(data: { name: string; redirectUris: string[] }): Promise<OAuthClient>;
  createServiceClient(data: { name: string }): Promise<OAuthClient>;
  /** Stores the service app's signing secret (encrypted by the repo). */
  setClientSecret(id: string, secret: string): Promise<void>;
  /** The service app and its signing secret (decrypted), or null. */
  findServiceSecret(id: string): Promise<{ client: OAuthClient; secret: string } | null>;
  findClient(id: string): Promise<OAuthClient | null>;
  setClientBlocked(id: string, blocked: boolean): Promise<void>;
  touchClient(id: string): Promise<void>;
  listClients(): Promise<OAuthClientView[]>;

  /** The person's active (not revoked) grant for the app, if any. */
  findActiveGrant(clientId: string, userId: string): Promise<OAuthGrant | null>;
  createGrant(data: { clientId: string; userId: string; scope: string }): Promise<OAuthGrant>;
  findGrant(id: string): Promise<OAuthGrant | null>;
  listGrantsByUser(userId: string): Promise<OAuthGrantView[]>;
  /** Revokes the grant AND every token of it. */
  revokeGrant(id: string, byUserId: string | null): Promise<void>;
  touchGrant(id: string): Promise<void>;

  createCode(data: { codeHash: string; grantId: string; redirectUri: string; codeChallenge: string; expiresAt: Date }): Promise<void>;
  /** Marks the code used and returns it — null if unknown. `alreadyUsed` = replay. */
  consumeCode(codeHash: string): Promise<{
    grantId: string;
    redirectUri: string;
    codeChallenge: string;
    expiresAt: Date;
    alreadyUsed: boolean;
  } | null>;

  createTokens(data: {
    grantId: string;
    accessTokenHash: string;
    refreshTokenHash: string;
    accessExpiresAt: Date;
    refreshExpiresAt: Date;
  }): Promise<void>;
  findTokenByAccess(hash: string): Promise<{ id: string; grantId: string; accessExpiresAt: Date; revokedAt: Date | null } | null>;
  findTokenByRefresh(hash: string): Promise<{ id: string; grantId: string; refreshExpiresAt: Date; revokedAt: Date | null } | null>;
  revokeToken(id: string): Promise<void>;
}
