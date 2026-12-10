import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "@prisma/client";

/**
 * Which company a write belongs to. Today there is one company (the
 * locadora); the first one is read once and kept. Multi-tenant later: a
 * request runs inside `runAsCompany(id, …)` (from the subdomain/token) and
 * every create below it gets that id — no write path has to change.
 */
const scoped = new AsyncLocalStorage<string>();
let single: string | null = null;

export function runAsCompany<T>(companyId: string, fn: () => T): T {
  return scoped.run(companyId, fn);
}

/** The company of the current request, else the only one (null before the seed creates it). */
export async function currentCompanyId(db: Pick<PrismaClient, "company">): Promise<string | null> {
  const inScope = scoped.getStore();
  if (inScope) return inScope;
  if (single) return single;
  const first = await db.company.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  if (first) single = first.id;
  return single;
}

/** Tests and the seed (a company created/removed under a running process). */
export function forgetCompanyId(): void {
  single = null;
}
