import { NextResponse } from "next/server";
import { UnauthorizedError } from "@/core/shared/errors";
import { apiRoute, getBearer, preflight } from "@/lib/api-v1";
import { getPwaState } from "@/lib/pwa-usage";
import { userRoleLabel } from "@/lib/labels";
import { staffCapabilities } from "@/core/users/user-policy";

export const OPTIONS = preflight;

/**
 * Staff, customer or partner — `user.kind` ("user" | "customer" | "partner")
 * tells the realm. `user.pwa` = uso do app instalado e estado do convite (o SPA
 * decide se convida); o parceiro ainda não tem (null). Staff also gets
 * `roleLabel` (from the labels catalog) and `can` — what they may do, computed
 * here (`staffCapabilities`), so the SPA never copies the role rules.
 */
export const GET = apiRoute(async (req) => {
  const user = await getBearer(req);
  if (!user) throw new UnauthorizedError("Sessão inválida ou expirada");
  const pwa = user.kind === "partner" ? null : await getPwaState(user.kind, user.id);
  const staff = user.kind === "user" ? { roleLabel: userRoleLabel(user.role), can: staffCapabilities(user) } : {};
  return NextResponse.json({ user: { ...user, pwa, ...staff } });
});
