import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SearchEntry } from "./search-entry";
import { CHANGE_OVERLAP_MS, SearchIndexService, hourInBrasilia } from "./search-index.service";
import type { SearchIndexStore, SearchSource, StoredSearchEntry } from "./search.ports";

const entry = (id: string, title: string): SearchEntry => ({
  entityType: "customer",
  entityId: id,
  companyId: null,
  title,
  subtitle: null,
  body: null,
  keywords: null,
  targetType: "customer",
  targetId: id,
  dates: [],
  amounts: [],
  boost: 0,
  occurredAt: null,
  details: [],
} as SearchEntry);

function setup() {
  let rows = [entry("a", "Ana"), entry("b", "Beto")];
  const calls: { full: number; changedSince: Date[] } = { full: 0, changedSince: [] };
  const source: SearchSource = {
    async loadAll() {
      calls.full++;
      return rows;
    },
    async loadChanged(since) {
      calls.changedSince.push(since);
      return { entries: rows.filter((r) => r.title.endsWith("*")), existing: new Set(rows.map((r) => `customer:${r.entityId}`)) };
    },
  };
  const index = new Map<string, StoredSearchEntry>();
  const store = {
    async listHashes() {
      return new Map([...index].map(([k, v]) => [k, v.hash]));
    },
    async upsert(es: StoredSearchEntry[]) {
      for (const e of es) index.set(`${e.entityType}:${e.entityId}`, e);
    },
    async remove(keys: { entityType: string; entityId: string }[]) {
      for (const k of keys) index.delete(`${k.entityType}:${k.entityId}`);
    },
  } as unknown as SearchIndexStore;
  let clock = new Date("2026-12-09T12:00:00Z");
  const service = new SearchIndexService(source, store, 10, () => clock);
  return {
    service,
    index,
    calls,
    setRows: (r: SearchEntry[]) => (rows = r),
    tick: (ms: number) => (clock = new Date(clock.getTime() + ms)),
  };
}

describe("índice da busca: só o que mudou", () => {
  it("a primeira passada do processo é completa; as seguintes, só o que mudou desde a anterior", async () => {
    const t = setup();
    const first = await t.service.syncChanged();
    assert.equal(first.mode, "full");
    assert.equal(t.index.size, 2);
    t.tick(5 * 60_000);
    t.setRows([entry("a", "Ana Maria*"), entry("b", "Beto")]);
    const second = await t.service.syncChanged();
    assert.equal(second.mode, "changed");
    assert.equal(second.written, 1);
    assert.equal(t.index.get("customer:a")?.title, "Ana Maria*");
    // Looks back from the previous pass's start, with the overlap.
    assert.equal(t.calls.changedSince[0].getTime(), new Date("2026-12-09T12:00:00Z").getTime() - CHANGE_OVERLAP_MS);
  });

  it("registro apagado sai do índice na passada incremental", async () => {
    const t = setup();
    await t.service.sync();
    t.setRows([entry("a", "Ana")]);
    const r = await t.service.syncChanged();
    assert.equal(r.removed, 1);
    assert.deepEqual([...t.index.keys()], ["customer:a"]);
  });

  it("mudança demais (fonte devolve null) cai na passada completa", async () => {
    const t = setup();
    await t.service.sync();
    const source = (t.service as unknown as { source: SearchSource }).source;
    source.loadChanged = async () => null;
    const r = await t.service.syncChanged();
    assert.equal(r.mode, "full");
    assert.equal(t.calls.full, 2);
  });

  it("hora de Brasília (a varredura completa é de madrugada)", () => {
    assert.equal(hourInBrasilia(new Date("2026-12-09T06:30:00Z")), 3);
    assert.equal(hourInBrasilia(new Date("2026-12-09T02:59:00Z")), 23);
  });
});
