import type { NextAuthConfig, DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    // `kind` separates the two realms sharing this cookie: "user" (staff, at
    // /gestao) and "customer" (portal, at /area-cliente). NOT an entity merge —
    // the customer is its own table; kind only tags the session.
    user: { id: string; role: string; kind: string } & DefaultSession["user"];
  }
}

/**
 * Edge-safe base config shared by the Node auth instance (src/lib/auth.ts) and
 * the middleware. Holds NO provider that touches Prisma/bcrypt, so it runs in
 * the middleware (Edge) runtime — which only needs to READ the JWT, never sign
 * one in.
 */
export const authConfig = {
  session: { strategy: "jwt" },
  trustHost: true,
  pages: { signIn: "/gestao/entrar" },
  // Real providers live in the Node instance (src/lib/auth.ts); the middleware
  // only reads the JWT, so an empty list keeps this config Edge-safe.
  providers: [],
  callbacks: {
    // Route gating (which realm sees /gestao vs /area-cliente, and where a
    // wrong-realm session is bounced) lives in middleware.ts, so it can send a
    // logged-in person to THEIR OWN home instead of the login page.
    jwt: ({ token, user }) => {
      if (user) {
        token.id = user.id;
        token.role = (user as { role?: string }).role;
        token.kind = (user as { kind?: string }).kind ?? "user";
      }
      return token;
    },
    session: ({ session, token }) => {
      session.user.id = token.id as string;
      session.user.role = (token.role as string) ?? "AGENT";
      session.user.kind = (token.kind as string) ?? "user";
      return session;
    },
  },
} satisfies NextAuthConfig;
