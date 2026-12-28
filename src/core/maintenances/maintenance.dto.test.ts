import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMaintenanceSchema, customerOilChangeSchema, updateMaintenanceSchema } from "./maintenance.dto";

const base = { vehicleId: "v1", type: "CORRECTIVE", performedAt: "2026-12-01", services: ["PARTS"] };

describe("manutenção: km do painel obrigatório (01/12/2026)", () => {
  it("recusa sem km, com km zero ou nulo", () => {
    assert.equal(createMaintenanceSchema.safeParse(base).success, false);
    assert.equal(createMaintenanceSchema.safeParse({ ...base, mileage: 0 }).success, false);
    assert.equal(createMaintenanceSchema.safeParse({ ...base, mileage: null }).success, false);
  });
  it("aceita o km (também como texto, do formulário)", () => {
    assert.equal(createMaintenanceSchema.parse({ ...base, mileage: 15300 }).mileage, 15300);
    assert.equal(createMaintenanceSchema.parse({ ...base, mileage: "15300" }).mileage, 15300);
  });
  it("editar também pede o km", () => {
    const { vehicleId: _v, ...edit } = base;
    assert.equal(updateMaintenanceSchema.safeParse(edit).success, false);
    assert.equal(updateMaintenanceSchema.safeParse({ ...edit, mileage: 9000 }).success, true);
  });
  it("a mensagem diz o que falta", () => {
    const result = createMaintenanceSchema.safeParse(base);
    assert.equal(result.success, false);
    if (!result.success) assert.match(result.error.issues[0].message, /km do painel/);
  });
});

describe("troca de óleo do próprio cliente", () => {
  it("aceita sem km, mas não um km inválido", () => {
    const oil = { vehicleId: "v", type: "PREVENTIVE", performedAt: "2026-12-28", services: ["FLUIDS"] };
    assert.equal(customerOilChangeSchema.parse({ ...oil, mileage: null }).mileage, null);
    assert.equal(customerOilChangeSchema.parse({ ...oil, mileage: 15300 }).mileage, 15300);
    assert.equal(customerOilChangeSchema.safeParse({ ...oil, mileage: 0 }).success, false);
  });
});
