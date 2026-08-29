import type { NextAuthConfig, DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: { id: string; role: string } & DefaultSession["user"];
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
  pages: { signIn: "/entrar" },
  // Real providers live in the Node instance (src/lib/auth.ts); the middleware
  // only reads the JWT, so an empty list keeps this config Edge-safe.
  providers: [],
  callbacks: {
    // Gate the management area. Returning false sends the visitor to the login
    // page and Auth.js appends `?callbackUrl=<requested-url>` automatically, so
    // after signing in they land exactly where they were headed (handy for
    // sharing deep links between users).
    authorized: ({ auth, request }) => {
      if (request.nextUrl.pathname.startsWith("/gestao")) {
        return Boolean(auth?.user);
      }
      return true;
    },
    jwt: ({ token, user }) => {
      if (user) {
        token.id = user.id;
        token.role = (user as { role?: string }).role;
      }
      return token;
    },
    session: ({ session, token }) => {
      session.user.id = token.id as string;
      session.user.role = (token.role as string) ?? "AGENT";
      return session;
    },
  },
} satisfies NextAuthConfig;
