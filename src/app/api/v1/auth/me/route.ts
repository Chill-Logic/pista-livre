import { NextResponse } from "next/server";
import { UnauthorizedError } from "@/core/shared/errors";
import { apiRoute, getBearer, preflight } from "@/lib/api-v1";
import { getPwaState } from "@/lib/pwa-usage";

export const OPTIONS = preflight;

/**
 * Staff, customer or partner — `user.kind` ("user" | "customer" | "partner")
 * tells the realm. `user.pwa` = uso do app instalado e estado do convite (o SPA
 * decide se convida); o parceiro ainda não tem (null).
 */
export const GET = apiRoute(async (req) => {
  const user = await getBearer(req);
  if (!user) throw new UnauthorizedError("Sessão inválida ou expirada");
  return NextResponse.json({
    user: { ...user, pwa: user.kind === "partner" ? null : await getPwaState(user.kind, user.id) },
  });
});
