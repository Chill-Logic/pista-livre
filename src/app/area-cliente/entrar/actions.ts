"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/lib/auth";
import { safeInternalPath } from "@/lib/safe-redirect";

export interface CustomerLoginState {
  error?: string;
}

/** Portal login by e-mail or CPF. Initial password is the customer's CPF. */
export async function customerLogin(
  _prev: CustomerLoginState,
  formData: FormData,
): Promise<CustomerLoginState> {
  const next = safeInternalPath(formData.get("callbackUrl"), "/area-cliente");
  const redirectTo = next.startsWith("/area-cliente") ? next : "/area-cliente";

  try {
    await signIn("customer", {
      identifier: formData.get("identifier"),
      password: formData.get("password"),
      redirectTo,
    });
    return {};
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "E-mail/CPF ou senha inválidos" };
    }
    throw error;
  }
}
