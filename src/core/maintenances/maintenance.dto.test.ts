import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMaintenanceSchema, updateMaintenanceSchema } from "./maintenance.dto";

const base = { vehicleId: "v1", type: "CORRECTIVE", performedAt: "2026-12-01", services: ["PARTS"] };

describe("manutenção: km do painel opcional (29/12/2026)", () => {
  it("aceita sem km, nulo ou ausente", () => {
    assert.equal(createMaintenanceSchema.parse(base).mileage, null);
    assert.equal(createMaintenanceSchema.parse({ ...base, mileage: null }).mileage, null);
  });
  it("aceita o km (também como texto, do formulário)", () => {
    assert.equal(createMaintenanceSchema.parse({ ...base, mileage: 15300 }).mileage, 15300);
    assert.equal(createMaintenanceSchema.parse({ ...base, mileage: "15300" }).mileage, 15300);
  });
  it("recusa um km inválido", () => {
    for (const mileage of [0, -5, 10_000_000, "abc"]) {
      assert.equal(createMaintenanceSchema.safeParse({ ...base, mileage }).success, false);
    }
  });
  it("editar também não exige o km", () => {
    const { vehicleId: _v, ...edit } = base;
    assert.equal(updateMaintenanceSchema.parse(edit).mileage, null);
    assert.equal(updateMaintenanceSchema.parse({ ...edit, mileage: 9000 }).mileage, 9000);
  });
});
