import { prisma } from "@/infra/db/prisma";

/**
 * Runs a periodic job only where its Postgres advisory lock was taken, so two
 * instances (or an overlapping deploy) never run it twice at the same time.
 * `pg_try_advisory_xact_lock` inside a transaction: the lock lives on that
 * connection and is released when the transaction ends — also when the
 * process dies (the connection drops). Busy = skipped (null), never queued.
 */
export async function withJobLock<T>(name: string, run: () => Promise<T>, maxMs = 30 * 60 * 1000): Promise<T | null> {
  return prisma.$transaction(
    async (tx) => {
      const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext(${`job:${name}`})) AS locked`;
      if (!locked) return null;
      return run();
    },
    { maxWait: 10_000, timeout: maxMs },
  );
}

/**
 * Which tick of a cadence this moment is, from the clock (not a counter in
 * memory): the same on every instance and after a restart.
 */
export function tickOfClock(now: Date, everyMs: number): number {
  return Math.floor(now.getTime() / everyMs);
}
