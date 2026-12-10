import { createHash, randomBytes } from "node:crypto";
import { ForbiddenError, NotFoundError } from "../shared/errors";
import {
  MCP_SCOPE,
  type OAuthClient,
  type OAuthClientView,
  type OAuthGrantView,
  type OAuthPrincipal,
  type OAuthTokenPair,
} from "./oauth.entity";
import type { OAuthRepository } from "./oauth.repository";
import { formatServiceToken } from "./service-signature";

const CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TTL_S = 60 * 60;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const secret = (prefix: string) => `${prefix}${randomBytes(32).toString("base64url")}`;

/** An OAuth error as the spec words it (error + description), for the routes to render. */
export class OAuthError extends Error {
  readonly isOAuthError = true;
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

/**
 * By shape, not `instanceof`: Next bundles the core into several module
 * graphs, and a class from one isn't the same class in another.
 */
export function isOAuthError(error: unknown): error is OAuthError {
  return typeof error === "object" && error !== null && (error as { isOAuthError?: unknown }).isOAuthError === true;
}

/** The two errors that must NOT redirect back (unknown app / unregistered redirect). */
export const UNSAFE_TO_REDIRECT = new Set(["invalid_client", "invalid_redirect"]);

/** Query of GET /authorize, already read by the route. */
export interface AuthorizeParams {
  responseType: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state: string | null;
  scope: string | null;
}

/**
 * https everywhere; plain http only on the loopback (desktop/CLI clients open a
 * local port to catch the code — RFC 8252). Nothing else: no wildcards, no
 * custom schemes.
 */
function isAllowedRedirect(uri: string): boolean {
  try {
    const url = new URL(uri);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

/** RFC 8252 §7.3: a loopback redirect may come back on any port. */
function sameRedirect(registered: string, asked: string): boolean {
  if (registered === asked) return true;
  try {
    const a = new URL(registered);
    const b = new URL(asked);
    const loopback = ["localhost", "127.0.0.1", "[::1]"];
    return (
      a.protocol === "http:" &&
      loopback.includes(a.hostname) &&
      a.hostname === b.hostname &&
      a.pathname === b.pathname &&
      a.protocol === b.protocol
    );
  } catch {
    return false;
  }
}

/**
 * OAuth 2.1 authorization server for the MCP: dynamic client registration,
 * authorization code + PKCE (S256, mandatory), short access tokens and
 * ROTATING refresh tokens — only hashes are stored. Every token speaks for one
 * person through one app; revoking the grant (admin or the person) cuts it.
 */
export class OAuthService {
  constructor(private readonly repo: OAuthRepository) {}

  /** RFC 7591 (subset): name + redirect URIs → a public client (PKCE, no secret). */
  async registerClient(input: { client_name?: unknown; redirect_uris?: unknown }): Promise<OAuthClient> {
    const uris = Array.isArray(input.redirect_uris) ? input.redirect_uris.filter((u): u is string => typeof u === "string") : [];
    if (uris.length === 0 || uris.length > 10) {
      throw new OAuthError("invalid_redirect_uri", "Informe de 1 a 10 redirect_uris.");
    }
    const bad = uris.find((u) => !isAllowedRedirect(u));
    if (bad) throw new OAuthError("invalid_redirect_uri", `redirect_uri não permitido: ${bad}`);
    const name = typeof input.client_name === "string" && input.client_name.trim() ? input.client_name.trim().slice(0, 120) : "Aplicativo MCP";
    return this.repo.createClient({ name, redirectUris: uris });
  }

  /**
   * Checks an authorization request BEFORE showing the consent screen. An
   * unknown client or a redirect that isn't registered must not redirect
   * anywhere (open redirect) — they throw; the rest is reported to the app.
   */
  async checkAuthorize(params: AuthorizeParams): Promise<OAuthClient> {
    const client = await this.repo.findClient(params.clientId);
    if (!client) throw new OAuthError("invalid_client", "Aplicativo não registrado.");
    if (!client.redirectUris.some((u) => sameRedirect(u, params.redirectUri))) {
      throw new OAuthError("invalid_redirect", "redirect_uri não registrado para este aplicativo.");
    }
    if (client.blocked) throw new OAuthError("access_denied", "Este aplicativo foi bloqueado pelo administrador.", 403);
    if (params.responseType !== "code") throw new OAuthError("unsupported_response_type", "Só response_type=code.");
    if (!params.codeChallenge || params.codeChallengeMethod !== "S256") {
      throw new OAuthError("invalid_request", "PKCE obrigatório (code_challenge com S256).");
    }
    if (params.scope && params.scope.split(" ").some((s) => s && s !== MCP_SCOPE)) {
      throw new OAuthError("invalid_scope", `Escopo suportado: ${MCP_SCOPE}.`);
    }
    return client;
  }

  /** The person approved: grant (reused when it exists) + a one-time code. */
  async approve(userId: string, params: AuthorizeParams): Promise<string> {
    await this.checkAuthorize(params);
    const grant =
      (await this.repo.findActiveGrant(params.clientId, userId)) ??
      (await this.repo.createGrant({ clientId: params.clientId, userId, scope: MCP_SCOPE }));
    const code = secret("plc_");
    await this.repo.createCode({
      codeHash: sha256(code),
      grantId: grant.id,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    });
    return this.redirect(params.redirectUri, { code, state: params.state });
  }

  /** The person refused: tell the app, as the spec says. */
  async deny(params: AuthorizeParams): Promise<string> {
    await this.checkAuthorize(params);
    return this.redirect(params.redirectUri, { error: "access_denied", state: params.state });
  }

  /** grant_type=authorization_code: code + PKCE verifier → token pair. */
  async exchangeCode(input: { code: string; redirectUri: string; clientId: string; codeVerifier: string }): Promise<OAuthTokenPair> {
    const code = await this.repo.consumeCode(sha256(input.code));
    if (!code) throw new OAuthError("invalid_grant", "Código inválido.");
    const grant = await this.repo.findGrant(code.grantId);
    if (!grant || grant.revokedAt) throw new OAuthError("invalid_grant", "Autorização revogada.");
    if (code.alreadyUsed) {
      // A replayed code means it leaked: the spec says revoke what it issued.
      await this.repo.revokeGrant(grant.id, null);
      throw new OAuthError("invalid_grant", "Código já usado: a autorização foi revogada por segurança.");
    }
    if (code.expiresAt.getTime() < Date.now()) throw new OAuthError("invalid_grant", "Código expirado.");
    if (grant.clientId !== input.clientId) throw new OAuthError("invalid_grant", "Código de outro aplicativo.");
    if (code.redirectUri !== input.redirectUri) throw new OAuthError("invalid_grant", "redirect_uri diferente do autorizado.");
    const challenge = createHash("sha256").update(input.codeVerifier ?? "").digest("base64url");
    if (!input.codeVerifier || challenge !== code.codeChallenge) {
      throw new OAuthError("invalid_grant", "code_verifier não confere (PKCE).");
    }
    await this.clientUsable(grant.clientId);
    return this.issue(grant.id, grant.scope);
  }

  /** grant_type=refresh_token: ROTATES — the old pair dies, a new one is issued. */
  async refresh(input: { refreshToken: string; clientId: string }): Promise<OAuthTokenPair> {
    const token = await this.repo.findTokenByRefresh(sha256(input.refreshToken));
    if (!token) throw new OAuthError("invalid_grant", "Token de renovação inválido.");
    const grant = await this.repo.findGrant(token.grantId);
    if (!grant || grant.revokedAt) throw new OAuthError("invalid_grant", "Autorização revogada.");
    if (token.revokedAt) {
      // A rotated-out refresh token coming back = theft: kill the grant.
      await this.repo.revokeGrant(grant.id, null);
      throw new OAuthError("invalid_grant", "Token de renovação já usado: autorização revogada por segurança.");
    }
    if (token.refreshExpiresAt.getTime() < Date.now()) throw new OAuthError("invalid_grant", "Token de renovação expirado.");
    if (grant.clientId !== input.clientId) throw new OAuthError("invalid_grant", "Token de outro aplicativo.");
    await this.clientUsable(grant.clientId);
    await this.repo.revokeToken(token.id);
    return this.issue(grant.id, grant.scope);
  }

  /** RFC 7009: revoke an access or refresh token (always 200, even if unknown). */
  async revokeToken(token: string): Promise<void> {
    const hash = sha256(token);
    const found = (await this.repo.findTokenByAccess(hash)) ?? (await this.repo.findTokenByRefresh(hash));
    if (found) await this.repo.revokeToken(found.id);
  }

  /** The Bearer of an MCP call → who it speaks for (null = no access). */
  async authenticate(accessToken: string): Promise<OAuthPrincipal | null> {
    const token = await this.repo.findTokenByAccess(sha256(accessToken));
    if (!token || token.revokedAt || token.accessExpiresAt.getTime() < Date.now()) return null;
    const grant = await this.repo.findGrant(token.grantId);
    if (!grant || grant.revokedAt) return null;
    const client = await this.repo.findClient(grant.clientId);
    if (!client || client.blocked) return null;
    await Promise.all([this.repo.touchGrant(grant.id), this.repo.touchClient(client.id)]);
    return { userId: grant.userId, clientId: grant.clientId, grantId: grant.id, scope: grant.scope };
  }

  // --- service apps (an interface that acts as whoever talks to it) ---

  /**
   * Creates a service app. The token (`pls_<id>.<secret>`) is shown ONCE; the
   * secret is kept encrypted because the backend needs it to check signatures.
   */
  async createServiceClient(name: string): Promise<{ client: OAuthClient; token: string }> {
    const client = await this.repo.createServiceClient({ name });
    const secret = randomBytes(32).toString("base64url");
    await this.repo.setClientSecret(client.id, secret);
    return { client, token: formatServiceToken(client.id, secret) };
  }

  /**
   * New token for a service app. Without `graceMs` the old one stops at once
   * (a leaked token). With it, the old one keeps working until the app signs a
   * request with the new one (`confirmServiceSecret`) or the grace ends — so a
   * delivery that fails halfway never leaves the app locked out.
   */
  async rotateServiceSecret(id: string, graceMs = 0): Promise<string> {
    const client = await this.repo.findClient(id);
    if (!client || client.kind !== "service") throw new NotFoundError("OAuthClient", id);
    const secret = randomBytes(32).toString("base64url");
    await this.repo.setClientSecret(id, secret, graceMs > 0 ? new Date(Date.now() + graceMs) : undefined);
    return formatServiceToken(id, secret);
  }

  /**
   * The signing secrets of a service app that may call us: the current one and,
   * during a rotation, the previous one (null = unknown/blocked).
   */
  async serviceSecrets(clientId: string): Promise<{ current: string; previous: string | null } | null> {
    const found = await this.repo.findServiceSecret(clientId);
    if (!found || found.client.blocked) return null;
    await this.repo.touchClient(clientId);
    return { current: found.secret, previous: found.previous };
  }

  /** The app signed with the new secret: the previous one is revoked. */
  async confirmServiceSecret(clientId: string): Promise<void> {
    await this.repo.dropPreviousSecret(clientId);
  }

  // --- management (admin: everyone; a person: their own) ---

  listClients(): Promise<OAuthClientView[]> {
    return this.repo.listClients();
  }

  listMyGrants(userId: string): Promise<OAuthGrantView[]> {
    return this.repo.listGrantsByUser(userId);
  }

  async setClientBlocked(id: string, blocked: boolean): Promise<void> {
    if (!(await this.repo.findClient(id))) throw new NotFoundError("OAuthClient", id);
    await this.repo.setClientBlocked(id, blocked);
  }

  /** Admin revokes anyone's; a person only their own. */
  async revokeGrant(id: string, by: { userId: string; isAdmin: boolean }): Promise<void> {
    const grant = await this.repo.findGrant(id);
    if (!grant) throw new NotFoundError("OAuthGrant", id);
    if (!by.isAdmin && grant.userId !== by.userId) {
      throw new ForbiddenError("Só o administrador revoga a autorização de outra pessoa");
    }
    if (!grant.revokedAt) await this.repo.revokeGrant(id, by.userId);
  }

  private async clientUsable(clientId: string): Promise<void> {
    const client = await this.repo.findClient(clientId);
    if (!client || client.blocked || client.kind !== "oauth") {
      throw new OAuthError("invalid_client", "Aplicativo bloqueado ou removido.", 401);
    }
  }

  private async issue(grantId: string, scope: string): Promise<OAuthTokenPair> {
    const access = secret("pla_");
    const refresh = secret("plr_");
    await this.repo.createTokens({
      grantId,
      accessTokenHash: sha256(access),
      refreshTokenHash: sha256(refresh),
      accessExpiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000),
      refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    });
    return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope };
  }

  private redirect(uri: string, params: Record<string, string | null>): string {
    const url = new URL(uri);
    for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
    return url.toString();
  }
}

