import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { optimisticUpdate } from "./optimistic-update";
import { currentRateOf } from "./rate-segments";

/** A row two writers race on: `rival` writes once between our read and write. */
function store(rivalWrites: number) {
  let row = { version: 0, credits: [] as string[] };
  let rivals = rivalWrites;
  return {
    get: () => row,
    read: async () => ({ ...row, credits: [...row.credits] }),
    write: async (version: number, credits: string[]) => {
      if (rivals > 0) {
        rivals--;
        row = { version: row.version + 1, credits: [...row.credits, "rival"] };
      }
      if (row.version !== version) return false;
      row = { version: row.version + 1, credits };
      return true;
    },
  };
}

describe("optimisticUpdate", () => {
  it("re-reads and re-applies on a concurrent write: nothing is lost", async () => {
    const s = store(1);
    await optimisticUpdate({
      read: s.read,
      mutate: (r) => [...r.credits, "mine"],
      write: s.write,
    });
    assert.deepEqual(s.get().credits, ["rival", "mine"]);
  });

  it("gives up with a 409 after the attempts", async () => {
    const s = store(10);
    await assert.rejects(
      optimisticUpdate({ read: s.read, mutate: (r) => [...r.credits, "x"], write: s.write, attempts: 3 }),
      (e: { httpStatus?: number }) => e.httpStatus === 409,
    );
  });

  it("null from mutate writes nothing", async () => {
    const s = store(0);
    const out = await optimisticUpdate({ read: s.read, mutate: () => null, write: s.write });
    assert.equal(out.written, false);
    assert.equal(s.get().version, 0);
  });
});

describe("currentRateOf", () => {
  const segs = [
    { from: "2026-11-01", rate: 450, ratePeriod: "WEEKLY" as const, debtShare: 0, debtSharePeriod: "WEEKLY" as const },
    { from: "2026-12-10", rate: 70, ratePeriod: "DAILY" as const, debtShare: 0, debtSharePeriod: "WEEKLY" as const },
  ];
  it("is the last segment that already started (Brasília day)", () => {
    assert.deepEqual(currentRateOf(segs, "2026-12-09"), { rate: 450, ratePeriod: "WEEKLY" });
    assert.deepEqual(currentRateOf(segs, "2026-12-10"), { rate: 70, ratePeriod: "DAILY" });
  });
  it("before the first segment, the first one", () => {
    assert.deepEqual(currentRateOf(segs, "2026-10-01"), { rate: 450, ratePeriod: "WEEKLY" });
  });
});
