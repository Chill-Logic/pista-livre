import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import {
  verifyCustomerCredentials,
  verifyStaffCredentials,
} from "@/lib/credentials";
import { authConfig } from "./auth.config";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    // Staff (/gestao/entrar). `kind: "user"` tags the session.
    Credentials({
      credentials: { email: {}, password: {} },
      authorize: async (raw) => {
        const user = await verifyStaffCredentials(raw);
        return user ? { ...user, kind: "user" } : null;
      },
    }),
    // Customer portal (/area-cliente/entrar). Login by e-mail OR CPF; initial
    // password is the CPF. A separate realm over the same cookie — the Customer
    // is its own entity, never a User row. `kind: "customer"` tags the session.
    Credentials({
      id: "customer",
      name: "customer",
      credentials: { identifier: {}, password: {} },
      authorize: async (raw) => {
        const customer = await verifyCustomerCredentials(raw);
        return customer
          ? { ...customer, role: "CUSTOMER", kind: "customer" }
          : null;
      },
    }),
  ],
});
