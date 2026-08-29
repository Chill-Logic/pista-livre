import { NextResponse } from "next/server";
import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth.config";

// Edge middleware built from the Prisma-free base config: it only reads the JWT.
// It is the guard for BOTH realms, and bounces a wrong-realm session to ITS OWN
// home — an admin who types /area-cliente lands on /gestao; a customer who types
// /gestao lands on /area-cliente (idempotent, no login bounce). The two login
// pages are public.
const { auth } = NextAuth(authConfig);

const STAFF_LOGIN = "/gestao/entrar";
const CUSTOMER_LOGIN = "/area-cliente/entrar";

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const user = req.auth?.user;
  const kind = user?.kind;

  const home = (path: string) => NextResponse.redirect(new URL(path, req.url));
  const toLogin = (login: string) =>
    NextResponse.redirect(
      new URL(`${login}?callbackUrl=${encodeURIComponent(pathname)}`, req.url),
    );

  // Login pages are public.
  if (pathname === STAFF_LOGIN || pathname === CUSTOMER_LOGIN) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/gestao")) {
    if (!user) return toLogin(STAFF_LOGIN);
    if (kind !== "user") return home("/area-cliente");
  }
  if (pathname.startsWith("/area-cliente")) {
    if (!user) return toLogin(CUSTOMER_LOGIN);
    if (kind !== "customer") return home("/gestao");
  }
  return NextResponse.next();
});

export const config = {
  matcher: ["/gestao/:path*", "/area-cliente/:path*"],
};
