import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/infra/db/prisma";
import { container } from "@/infra/container";
import { authConfig } from "./auth.config";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const customerSchema = z.object({
  identifier: z.string().min(1),
  password: z.string().min(1),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    // Staff (/gestao/entrar). `kind: "user"` tags the session.
    Credentials({
      credentials: { email: {}, password: {} },
      authorize: async (raw) => {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
        });
        if (!user) return null;

        const valid = await bcrypt.compare(
          parsed.data.password,
          user.passwordHash,
        );
        if (!valid) return null;

        await prisma.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          kind: "user",
        };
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
        const parsed = customerSchema.safeParse(raw);
        if (!parsed.success) return null;

        const customer = await container.customers.login(
          parsed.data.identifier,
          parsed.data.password,
        );
        if (!customer) return null;

        return {
          id: customer.id,
          name: customer.name,
          email: customer.email,
          role: "CUSTOMER",
          kind: "customer",
        };
      },
    }),
  ],
});
