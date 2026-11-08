import { NextResponse } from "next/server";
import { UnauthorizedError } from "@/core/shared/errors";
import { apiRoute, getBearer, preflight } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** Staff or customer — `user.kind` ("user" | "customer") tells the realm. */
export const GET = apiRoute(async (req) => {
  const user = await getBearer(req);
  if (!user) throw new UnauthorizedError("Sessão inválida ou expirada");
  return NextResponse.json({ user });
});
