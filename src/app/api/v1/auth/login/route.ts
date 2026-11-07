import { NextResponse } from "next/server";
import { UnauthorizedError } from "@/core/shared/errors";
import { signApiToken } from "@/lib/api-token";
import { apiRoute, preflight } from "@/lib/api-v1";
import { verifyStaffCredentials } from "@/lib/credentials";

export const OPTIONS = preflight;

// Staff login of the SPA: same credentials check (and lockout) as /gestao/entrar,
// but answers with a Bearer token instead of setting the session cookie.
export const POST = apiRoute(async (req) => {
  const body = await req.json().catch(() => null);
  const user = await verifyStaffCredentials(body);
  if (!user) throw new UnauthorizedError("E-mail ou senha inválidos");

  const token = await signApiToken({ id: user.id, role: user.role, kind: "user" });
  return NextResponse.json({ token, user: { ...user, kind: "user" } });
});
