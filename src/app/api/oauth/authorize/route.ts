import { NextResponse } from "next/server";
import { UNSAFE_TO_REDIRECT, isOAuthError } from "@/core/oauth/oauth.service";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { readAuthorizeParams } from "@/lib/oauth/authorize-params";

/**
 * GET /api/oauth/authorize — checks the request (registered app, exact
 * redirect, PKCE S256) and sends the person to the consent screen in the
 * gestão SPA, where they log in with their own account and approve or refuse.
 * An unknown app or unregistered redirect gets an error page, never a redirect.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const params = readAuthorizeParams(url.searchParams);
  try {
    await container.oauth.checkAuthorize(params);
  } catch (error) {
    if (isOAuthError(error) && !UNSAFE_TO_REDIRECT.has(error.error)) {
      // Valid app + redirect: report to the app, as the spec says.
      const back = new URL(params.redirectUri);
      back.searchParams.set("error", error.error);
      back.searchParams.set("error_description", error.description);
      if (params.state) back.searchParams.set("state", params.state);
      return NextResponse.redirect(back.toString());
    }
    const message = isOAuthError(error) ? error.description : "Pedido de autorização inválido.";
    return new NextResponse(`Autorização recusada: ${message}`, {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const consent = new URL(`${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/autorizar-ia`);
  url.searchParams.forEach((value, key) => consent.searchParams.set(key, value));
  return NextResponse.redirect(consent.toString());
}
