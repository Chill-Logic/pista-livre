import { createHash } from "node:crypto";
import type { SearchEntry } from "./search-entry";
import type { SearchIndexStore, SearchSource, StoredSearchEntry } from "./search.ports";

const key = (e: { entityType: string; entityId: string }) => `${e.entityType}:${e.entityId}`;

export function entryHash(entry: SearchEntry): string {
  return createHash("sha1").update(JSON.stringify(entry)).digest("base64url");
}

export interface SyncResult {
  written: number;
  removed: number;
  total: number;
  ms: number;
  /** full = every record projected; changed = only what changed since the last pass. */
  mode: "full" | "changed";
}

/**
 * A pass looks back this much before the previous one started: a write whose
 * transaction committed a bit after its `updatedAt` is not missed.
 */
export const CHANGE_OVERLAP_MS = 60_000;

/**
 * Keeps `search_entries` equal to the real tables. No write path has to
 * remember the index: a pass projects records, compares fingerprints and
 * writes only what changed (deleted records leave the index) — idempotent.
 *
 * Two kinds of pass:
 * - `syncChanged()` (after every v1 write and domain event, debounced, and the
 *   5-minute timer): only the records with `updatedAt` after the previous pass
 *   and the ones that show them; deletions by comparing ids.
 * - `sync()` (boot and once a day in the early morning, Brasília): everything —
 *   catches what has no `updatedAt` (debt lenders, raw SQL writes), the day
 *   turning a charge overdue, and a new projection after a deploy.
 */
export class SearchIndexService {
  private running: Promise<SyncResult> | null = null;
  private pending: "full" | "changed" | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the last successful pass started (null = none yet in this process: full). */
  private watermark: Date | null = null;

  constructor(
    private readonly source: SearchSource,
    private readonly store: SearchIndexStore,
    private readonly debounceMs = 1500,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Everything. One pass at a time; asked during a pass, runs once more right after. */
  sync(): Promise<SyncResult> {
    return this.enqueue("full");
  }

  /** Only what changed since the previous pass (the first one in the process is full). */
  syncChanged(): Promise<SyncResult> {
    return this.enqueue("changed");
  }

  private enqueue(mode: "full" | "changed"): Promise<SyncResult> {
    if (this.running) {
      this.pending = this.pending === "full" || mode === "full" ? "full" : "changed";
      return this.running;
    }
    this.running = this.run(mode).finally(() => {
      this.running = null;
      const next = this.pending;
      this.pending = null;
      if (next) void this.enqueue(next).catch((error) => console.error("[search] sync failed:", error));
    });
    return this.running;
  }

  /** "Something changed": an incremental pass soon, once for a burst. Never throws. */
  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.syncChanged().catch((error) => console.error("[search] sync failed:", error));
    }, this.debounceMs);
    // Never keep a script (seed, test) alive just for the index.
    (this.timer as { unref?: () => void }).unref?.();
  }

  private async run(mode: "full" | "changed"): Promise<SyncResult> {
    const started = this.now();
    const since = mode === "changed" && this.watermark ? new Date(this.watermark.getTime() - CHANGE_OVERLAP_MS) : null;
    const partial = since ? await this.source.loadChanged(since) : null;
    const result = partial ? await this.applyChanged(partial, started) : await this.applyAll(started);
    this.watermark = started;
    return result;
  }

  private async applyAll(started: Date): Promise<SyncResult> {
    const [entries, hashes] = await Promise.all([this.source.loadAll(), this.store.listHashes()]);
    const alive = new Set<string>();
    const fresh: SearchEntry[] = [];
    for (const entry of entries) {
      const k = key(entry);
      if (alive.has(k)) continue;
      alive.add(k);
      fresh.push(entry);
    }
    return this.write(fresh, hashes, alive, started, "full");
  }

  private async applyChanged(
    partial: { entries: SearchEntry[]; existing: Set<string> },
    started: Date,
  ): Promise<SyncResult> {
    const hashes = await this.store.listHashes();
    const seen = new Set<string>();
    const fresh = partial.entries.filter((e) => {
      const k = key(e);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return this.write(fresh, hashes, partial.existing, started, "changed");
  }

  /** Writes the entries whose fingerprint changed; drops indexed keys not in `alive`. */
  private async write(
    entries: SearchEntry[],
    hashes: Map<string, string>,
    alive: Set<string>,
    started: Date,
    mode: "full" | "changed",
  ): Promise<SyncResult> {
    const changed: StoredSearchEntry[] = [];
    for (const entry of entries) {
      const hash = entryHash(entry);
      if (hashes.get(key(entry)) !== hash) changed.push({ ...entry, hash });
    }
    const gone = [...hashes.keys()]
      .filter((k) => !alive.has(k))
      .map((k) => {
        const at = k.indexOf(":");
        return { entityType: k.slice(0, at), entityId: k.slice(at + 1) };
      });
    for (let i = 0; i < changed.length; i += 200) await this.store.upsert(changed.slice(i, i + 200));
    if (gone.length > 0) await this.store.remove(gone);
    const total = mode === "full" ? alive.size : hashes.size + changed.filter((e) => !hashes.has(key(e))).length - gone.length;
    return { written: changed.length, removed: gone.length, total, ms: this.now().getTime() - started.getTime(), mode };
  }
}

/** Hour of the day in Brasília (0–23). */
export function hourInBrasilia(reference: Date = new Date()): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(reference);
  return Number(h);
}

/** The daily full pass runs from this hour on (early morning, Brasília), once per day. */
export const FULL_SWEEP_HOUR = 3;
