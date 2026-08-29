import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth.config";

// Edge middleware built from the Prisma-free base config: it only reads the JWT
// to gate the management area. Unauthenticated hits on /gestao/* are bounced to
// /entrar with ?callbackUrl set to the original URL (see authConfig.authorized).
export default NextAuth(authConfig).auth;

export const config = {
  matcher: ["/gestao/:path*"],
};
