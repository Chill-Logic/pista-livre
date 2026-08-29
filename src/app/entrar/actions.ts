"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/lib/auth";
import { safeInternalPath } from "@/lib/safe-redirect";

export interface LoginState {
  error?: string;
}

export async function login(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const redirectTo = safeInternalPath(formData.get("callbackUrl"));

  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo,
    });
    return {};
  } catch (error) {
    // signIn throws a redirect on success — let Next handle it.
    if (error instanceof AuthError) {
      return { error: "E-mail ou senha inválidos" };
    }
    throw error;
  }
}
