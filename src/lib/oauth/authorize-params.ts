import type { AuthorizeParams } from "@/core/oauth/oauth.service";

/** The query of /authorize (and what the consent screen sends back). */
export function readAuthorizeParams(source: URLSearchParams | Record<string, unknown>): AuthorizeParams {
  const get = (key: string) => {
    const value = source instanceof URLSearchParams ? source.get(key) : source[key];
    return typeof value === "string" ? value : "";
  };
  return {
    responseType: get("response_type"),
    clientId: get("client_id"),
    redirectUri: get("redirect_uri"),
    codeChallenge: get("code_challenge"),
    codeChallengeMethod: get("code_challenge_method"),
    state: get("state") || null,
    scope: get("scope") || null,
  };
}
