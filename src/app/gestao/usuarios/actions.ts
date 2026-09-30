"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth, signOut } from "@/lib/auth";
import { container } from "@/infra/container";
import { UnauthorizedError } from "@/core/shared/errors";
import { runAction, type ActionState } from "@/lib/action-result";

async function currentUser() {
  const session = await auth();
  return session?.user ?? null;
}

export async function createUserAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    const me = await currentUser();
    if (me?.role !== "ADMIN") {
      throw new UnauthorizedError("Apenas administradores criam usuários");
    }
    await container.users.create({
      name: String(formData.get("name") ?? ""),
      email: String(formData.get("email") ?? ""),
      cpf: String(formData.get("cpf") ?? ""),
      birthDate: String(formData.get("birthDate") ?? ""),
      password: String(formData.get("password") ?? ""),
      role: formData.get("role") as never,
    });
  });

  if (!result.ok) return result;
  revalidatePath("/gestao/usuarios");
  redirect("/gestao/usuarios");
}

export async function updateUserAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("userId") ?? "");

  const result = await runAction(async () => {
    const me = await currentUser();
    const isAdmin = me?.role === "ADMIN";
    const isSelf = me?.id === id;
    if (!isAdmin && !isSelf) {
      throw new UnauthorizedError("Você só pode editar a própria conta");
    }

    // Only admins may change a role (prevents self-promotion).
    let role = formData.get("role") as never;
    if (!isAdmin) {
      role = (await container.users.getById(id)).role as never;
    }

    await container.users.update(id, {
      name: String(formData.get("name") ?? ""),
      email: String(formData.get("email") ?? ""),
      cpf: String(formData.get("cpf") ?? ""),
      birthDate: String(formData.get("birthDate") ?? ""),
      role,
    });
  });

  if (result.ok) revalidatePath("/gestao/usuarios");
  return result;
}

export async function updatePasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const targetId = String(formData.get("userId") ?? "");

  return runAction(async () => {
    const me = await currentUser();
    if (!me) throw new UnauthorizedError("Sessão expirada");

    const isSelf = me.id === targetId;
    const isAdmin = me.role === "ADMIN";
    // Anyone may change their own password; only admins may reset a third
    // party's — and they authenticate with their OWN current password.
    if (!isSelf && !isAdmin) {
      throw new UnauthorizedError("Você só pode alterar a própria senha");
    }

    await container.users.updatePassword({
      actorId: me.id,
      targetId,
      currentPassword: String(formData.get("currentPassword") ?? ""),
      newPassword: String(formData.get("newPassword") ?? ""),
    });
  });
}

export async function deleteUserAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("userId") ?? "");
  const me = await currentUser();
  const isSelf = me?.id === id;
  const isAdmin = me?.role === "ADMIN";

  const result = await runAction(async () => {
    if (!isSelf && !isAdmin) {
      throw new UnauthorizedError("Você só pode excluir a própria conta");
    }
    await container.users.delete(id);
  });

  if (!result.ok) return result;
  revalidatePath("/gestao/usuarios");

  // Deleting your own account logs you out.
  if (isSelf) await signOut({ redirectTo: "/gestao/entrar" });
  redirect("/gestao/usuarios");
}
