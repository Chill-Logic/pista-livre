import { PrismaClient } from "@prisma/client";
import { companyScopedCreates } from "../tenancy/company-scoped-create";

// Reuse a single client across hot reloads in development to avoid exhausting
// the connection pool.
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/** A client with the company filled in on every create (also for seeds and scripts). */
export function createPrismaClient(): PrismaClient {
  const base = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
  // A query-only extension: same API, so it is still used as a PrismaClient.
  return base.$extends(companyScopedCreates(base)) as unknown as PrismaClient;
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
