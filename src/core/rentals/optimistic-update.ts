import { ConflictError } from "../shared/errors";

/**
 * Read-modify-write without lost updates (optimistic concurrency): reads the
 * row, asks `mutate` for the change (null = nothing to do; it may throw a
 * validation error), and writes only if the version is still the one read.
 * Someone wrote in between → reads again and re-applies, up to `attempts`
 * times, then a 409. `mutate` must be a pure function of what it gets.
 */
export async function optimisticUpdate<T extends { version: number }, P>(opts: {
  read: () => Promise<T>;
  mutate: (current: T) => P | null;
  /** Writes `patch` if the stored version is still `expectedVersion`; false = stale. */
  write: (expectedVersion: number, patch: P) => Promise<boolean>;
  attempts?: number;
}): Promise<{ current: T; written: boolean }> {
  const attempts = opts.attempts ?? 4;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const current = await opts.read();
    const patch = opts.mutate(current);
    if (patch === null) return { current, written: false };
    if (await opts.write(current.version, patch)) return { current, written: true };
  }
  throw new ConflictError("A locação foi alterada ao mesmo tempo por outra ação. Tente de novo.");
}
