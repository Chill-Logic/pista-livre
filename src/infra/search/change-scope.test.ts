import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { changeScope } from "./prisma-search-source";

const old = new Date("2026-12-01T00:00:00Z");
const fresh = new Date("2026-12-09T12:00:00Z");
const since = new Date("2026-12-09T00:00:00Z");
const v = (id: string, updatedAt = old) => ({ id, updatedAt, model: { updatedAt: old, brand: { updatedAt: old } } });

describe("o que a passada incremental reindexa", () => {
  it("cliente renomeado: ele e as locações dele (que mostram o nome)", () => {
    const s = changeScope(since, {
      customers: [{ id: "c1", updatedAt: fresh }, { id: "c2", updatedAt: old }],
      vehicles: [v("v1"), v("v2")],
      rentals: [
        { id: "r1", customerId: "c1", vehicleId: "v1", updatedAt: old },
        { id: "r2", customerId: "c2", vehicleId: "v2", updatedAt: old },
      ],
      leads: [], suppliers: [], partners: [],
    });
    assert.deepEqual([...s.customer], ["c1"]);
    assert.deepEqual([...s.rental], ["r1"]);
    assert.deepEqual([...s.vehicle], []);
  });

  it("locação alterada: ela, o cliente e o veículo (que mostram quem aluga)", () => {
    const s = changeScope(since, {
      customers: [{ id: "c1", updatedAt: old }],
      vehicles: [v("v1")],
      rentals: [{ id: "r1", customerId: "c1", vehicleId: "v1", updatedAt: fresh }],
      leads: [], suppliers: [], partners: [],
    });
    assert.deepEqual([...s.customer], ["c1"]);
    assert.deepEqual([...s.vehicle], ["v1"]);
    assert.equal(s.size, 3);
  });

  it("modelo renomeado conta como veículo alterado", () => {
    const s = changeScope(since, {
      customers: [],
      vehicles: [{ id: "v1", updatedAt: old, model: { updatedAt: fresh, brand: { updatedAt: old } } }],
      rentals: [], leads: [], suppliers: [], partners: [],
    });
    assert.deepEqual([...s.vehicle], ["v1"]);
  });
});
