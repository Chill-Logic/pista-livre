import { NextResponse } from "next/server";
import { UnauthorizedError } from "@/core/shared/errors";
import { apiRoute, getBearer, preflight } from "@/lib/api-v1";
import { markPwaInstalled } from "@/lib/pwa-usage";

export const OPTIONS = preflight;

/**
 * POST (sem corpo): clicou em "Instalar" no convite → grava `pwaInstalledAt`
 * (o primeiro clique vale) → 200 `pwa`. Staff ou cliente.
 */
export const POST = apiRoute(async (req) => {
  const user = await getBearer(req);
  if (!user) throw new UnauthorizedError("Sessão inválida ou expirada");
  return NextResponse.json(await markPwaInstalled(user.kind, user.id));
});
