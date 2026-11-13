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
}

/**
 * Keeps `search_entries` equal to the real tables. No write path has to
 * remember the index: `sync()` projects everything, compares fingerprints and
 * writes only what changed (deleted records leave the index). It is the
 * rebuild, the backfill and the repair at once — idempotent.
 *
 * Freshness: `schedule()` is called after every v1 write and every domain
 * event (debounced, so a burst of writes is one sync), and a timer in the
 * server catches what came from elsewhere (webhooks, jobs, MCP).
 */
export class SearchIndexService {
  private running: Promise<SyncResult> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly source: SearchSource,
    private readonly store: SearchIndexStore,
    private readonly debounceMs = 1500,
  ) {}

  /** One sync at a time; a call during a sync runs one more right after. */
  sync(): Promise<SyncResult> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        void this.sync().catch((error) => console.error("[search] sync failed:", error));
      }
    });
    return this.running;
  }

  /** "Something changed": sync soon, once for a burst. Never throws. */
  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.sync().catch((error) => console.error("[search] sync failed:", error));
    }, this.debounceMs);
    // Never keep a script (seed, test) alive just for the index.
    (this.timer as { unref?: () => void }).unref?.();
  }

  private async run(): Promise<SyncResult> {
    const started = Date.now();
    const [entries, hashes] = await Promise.all([this.source.loadAll(), this.store.listHashes()]);
    const changed: StoredSearchEntry[] = [];
    const alive = new Set<string>();
    for (const entry of entries) {
      const k = key(entry);
      if (alive.has(k)) continue;
      alive.add(k);
      const hash = entryHash(entry);
      if (hashes.get(k) !== hash) changed.push({ ...entry, hash });
    }
    const gone = [...hashes.keys()]
      .filter((k) => !alive.has(k))
      .map((k) => {
        const at = k.indexOf(":");
        return { entityType: k.slice(0, at), entityId: k.slice(at + 1) };
      });
    for (let i = 0; i < changed.length; i += 200) await this.store.upsert(changed.slice(i, i + 200));
    if (gone.length > 0) await this.store.remove(gone);
    return { written: changed.length, removed: gone.length, total: alive.size, ms: Date.now() - started };
  }
}
