import { NextResponse } from "next/server";
import { UnauthorizedError } from "@/core/shared/errors";
import { signApiToken } from "@/lib/api-token";
import { apiRoute, preflight } from "@/lib/api-v1";
import { verifyCustomerCredentials } from "@/lib/credentials";

export const OPTIONS = preflight;

// Portal login of the SPA (e-mail OR CPF): same check and lockout as
// /area-cliente/entrar, answering with a Bearer token.
export const POST = apiRoute(async (req) => {
  const body = await req.json().catch(() => null);
  const customer = await verifyCustomerCredentials(body);
  if (!customer) throw new UnauthorizedError("Credenciais inválidas");

  const token = await signApiToken({
    id: customer.id,
    role: "CUSTOMER",
    kind: "customer",
  });
  return NextResponse.json({
    token,
    user: { ...customer, role: "CUSTOMER", kind: "customer" },
  });
});
