import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/infra/db/prisma";
import { container } from "@/infra/container";
import {
  clearRateLimit,
  peekRateLimit,
  recordFailure,
} from "@/lib/rate-limit";
import { authConfig } from "./auth.config";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const customerSchema = z.object({
  identifier: z.string().min(1),
  password: z.string().min(1),
});

// Login lockout: 5 wrong attempts per identifier lock it for 15 min. The
// customer's initial password is their CPF, so brute force must have a brake.
const LOGIN_LIMIT = { limit: 5, windowMs: 15 * 60_000, blockMs: 15 * 60_000 };

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    // Staff (/gestao/entrar). `kind: "user"` tags the session.
    Credentials({
      credentials: { email: {}, password: {} },
      authorize: async (raw) => {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const rlKey = `login:staff:${parsed.data.email.toLowerCase()}`;
        if (peekRateLimit(rlKey)) return null; // locked out

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
        });
        if (!user) {
          recordFailure(rlKey, LOGIN_LIMIT);
          return null;
        }

        const valid = await bcrypt.compare(
          parsed.data.password,
          user.passwordHash,
        );
        if (!valid) {
          recordFailure(rlKey, LOGIN_LIMIT);
          return null;
        }

        clearRateLimit(rlKey);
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

        const rlKey = `login:customer:${parsed.data.identifier.toLowerCase()}`;
        if (peekRateLimit(rlKey)) return null; // locked out

        const customer = await container.customers.login(
          parsed.data.identifier,
          parsed.data.password,
        );
        if (!customer) {
          recordFailure(rlKey, LOGIN_LIMIT);
          return null;
        }

        clearRateLimit(rlKey);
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
