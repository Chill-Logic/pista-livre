import { NextResponse } from "next/server";
import { UnauthorizedError } from "@/core/shared/errors";
import { apiRoute, issueApiToken, preflight } from "@/lib/api-v1";
import { verifyPartnerCredentials } from "@/lib/credentials";

export const OPTIONS = preflight;

/**
 * POST /api/v1/auth/partner/login {email, password} → {token, user{id, name,
 * email, role: "PARTNER", kind: "partner"}}. The access app.parceiro uses;
 * 5 wrong tries lock the e-mail for 15 min.
 */
export const POST = apiRoute(async (req) => {
  const body = await req.json().catch(() => null);
  const partner = await verifyPartnerCredentials(body);
  if (!partner) throw new UnauthorizedError("Credenciais inválidas");

  const token = await issueApiToken("partner", partner.id, "PARTNER");
  return NextResponse.json({ token, user: { ...partner, role: "PARTNER", kind: "partner" } });
});
