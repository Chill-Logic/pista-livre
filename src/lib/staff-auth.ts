import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { UnauthorizedError } from "@/core/shared/errors";

export interface StaffSession {
  id: string;
  name: string;
  email: string;
  role: string;
}

/** Current staff user, or null if the session isn't a staff (`kind:user`) one. */
export async function getStaff(): Promise<StaffSession | null> {
  const session = await auth();
  if (!session?.user || session.user.kind !== "user") return null;
  return {
    id: session.user.id,
    name: session.user.name ?? session.user.email ?? "Usuário",
    email: session.user.email ?? "",
    role: session.user.role,
  };
}

/**
 * Page/RSC guard for the gestão area: returns the staff user or redirects to the
 * staff login. The middleware already blocks non-staff; this is a defensive
 * fallback for server components.
 */
export async function requireStaff(): Promise<StaffSession> {
  const staff = await getStaff();
  if (!staff) redirect("/gestao/entrar");
  return staff;
}

/**
 * Server-action guard: throws UnauthorizedError (mapped to an error by
 * `runAction`) when the caller isn't staff. Defense in depth — every sensitive
 * gestão action asserts this in-action, not just relying on the middleware.
 */
export async function assertStaff(): Promise<StaffSession> {
  const staff = await getStaff();
  if (!staff) throw new UnauthorizedError("Apenas usuários da gestão");
  return staff;
}

/** Server-action guard for admin-only operations. */
export async function assertAdmin(): Promise<StaffSession> {
  const staff = await assertStaff();
  if (staff.role !== "ADMIN") {
    throw new UnauthorizedError("Apenas administradores");
  }
  return staff;
}
