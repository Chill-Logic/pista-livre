import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyzeMaintenance,
  type AnalysisMaintenance,
  type AnalysisRental,
  type AnalysisVehicle,
  type MaintenanceAnalysisInput,
} from "./maintenance-analysis";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

const bike = (patch: Partial<AnalysisVehicle>): AnalysisVehicle => ({
  id: "v1",
  label: "Honda CG 160",
  plate: "AAA1A11",
  modelId: "cg",
  year: 2024,
  ownerId: null,
  ownerName: null,
  inFleetFrom: d("2026-01-01"),
  inFleetTo: null,
  ...patch,
});

const rental = (patch: Partial<AnalysisRental>): AnalysisRental => ({
  id: "r1",
  code: "LOC-1",
  vehicleId: "v1",
  customerId: "c1",
  customerName: "Ana",
  from: d("2026-01-01"),
  to: null,
  ...patch,
});

const maint = (patch: Partial<AnalysisMaintenance>): AnalysisMaintenance => ({
  id: "m1",
  vehicleId: "v1",
  rentalId: null,
  performedAt: d("2026-01-10"),
  type: "CORRECTIVE",
  services: ["TIRES"],
  cost: 100,
  provider: "Oficina A",
  description: null,
  payer: "COMPANY",
  ...patch,
});

const base = (patch: Partial<MaintenanceAnalysisInput>): MaintenanceAnalysisInput => ({
  dimension: "vehicle",
  from: "2026-01-01",
  to: "2026-01-30",
  vehicles: [bike({})],
  rentals: [],
  maintenances: [],
  revenues: [],
  readings: [],
  ...patch,
});

describe("analyzeMaintenance", () => {
  it("computes cost per vehicle-month, per km and share of revenue", () => {
    const out = analyzeMaintenance(
      base({
        rentals: [rental({})],
        maintenances: [maint({ cost: 300 })],
        revenues: [{ rentalId: "r1", paidAt: d("2026-01-15"), amount: 1500 }],
        readings: [
          { vehicleId: "v1", at: d("2026-01-01"), km: 1000 },
          { vehicleId: "v1", at: d("2026-01-30"), km: 3900 },
        ],
      }),
    );
    const row = out.rows[0];
    assert.equal(row.cost, 300);
    assert.equal(row.fleetMonths, 0.99); // 30 dias ÷ 30,4375
    assert.equal(row.costPerVehicleMonth, 304.38);
    assert.equal(row.km, 2900);
    assert.equal(row.costPerKm, 0.1);
    assert.equal(row.revenueShare, 20);
    assert.deepEqual(out.kmCoverage, { vehicles: 1, withKm: 1 });
  });

  it("gives each vehicle its own denominator", () => {
    const out = analyzeMaintenance(
      base({
        vehicles: [bike({}), bike({ id: "v2", plate: "BBB2B22", inFleetFrom: d("2026-01-16") })],
        maintenances: [maint({ cost: 100 }), maint({ id: "m2", vehicleId: "v2", cost: 100, performedAt: d("2026-01-20") })],
      }),
    );
    const v1 = out.rows.find((r) => r.key === "v1")!;
    const v2 = out.rows.find((r) => r.key === "v2")!;
    assert.equal(v1.fleetMonths, 0.99);
    assert.equal(v2.fleetMonths, 0.49); // 15 dias
    assert.ok(v2.costPerVehicleMonth! > v1.costPerVehicleMonth!);
    assert.equal(out.totals.cost, 200);
  });

  it("finds the rental by date when the maintenance has none, and buckets idle days", () => {
    const out = analyzeMaintenance(
      base({
        dimension: "customer",
        rentals: [rental({ from: d("2026-01-11"), to: d("2026-01-30") })],
        maintenances: [
          maint({ performedAt: d("2026-01-05"), cost: 50 }),
          maint({ id: "m2", performedAt: d("2026-01-20"), cost: 80 }),
        ],
      }),
    );
    const ana = out.rows.find((r) => r.key === "c1")!;
    const idle = out.rows.find((r) => r.key === "none")!;
    assert.equal(ana.cost, 80);
    assert.equal(idle.cost, 50);
    assert.equal(idle.label, "Sem locação (veículo parado)");
    // 10 dias parada + 20 alugada = 30 veículo-dias.
    assert.equal(Math.round((ana.fleetMonths + idle.fleetMonths) * 100), 99);
  });

  it("uses the fleet-wide denominator for attribute dimensions and splits services", () => {
    const out = analyzeMaintenance(
      base({
        dimension: "service",
        maintenances: [maint({ services: ["TIRES", "BRAKES"], cost: 101 })],
        revenues: [],
      }),
    );
    assert.equal(out.fleetWide, true);
    const tires = out.rows.find((r) => r.key === "TIRES")!;
    const brakes = out.rows.find((r) => r.key === "BRAKES")!;
    assert.equal(tires.cost + brakes.cost, 101);
    assert.equal(tires.fleetMonths, out.totals.fleetMonths);
    assert.equal(tires.count, 1);
    assert.equal(brakes.count, 1);
  });

  it("orders tenure buckets and drills into a group", () => {
    const out = analyzeMaintenance(
      base({
        dimension: "tenure",
        from: "2026-01-01",
        to: "2026-06-30",
        rentals: [rental({})],
        maintenances: [
          maint({ performedAt: d("2026-01-10"), cost: 10 }),
          maint({ id: "m2", performedAt: d("2026-05-10"), cost: 20 }),
        ],
        groupKey: "m4_6",
      }),
    );
    assert.deepEqual(out.rows.map((r) => r.key), ["m1", "m2_3", "m4_6"]);
    assert.deepEqual(out.maintenances?.map((m) => m.id), ["m2"]);
    assert.equal(out.maintenances?.[0].rentalCode, "LOC-1");
  });

  it("ignores odometer readings that go backwards and maintenances out of the period", () => {
    const out = analyzeMaintenance(
      base({
        maintenances: [maint({ performedAt: d("2025-12-31") })],
        readings: [
          { vehicleId: "v1", at: d("2026-01-01"), km: 5000 },
          { vehicleId: "v1", at: d("2026-01-10"), km: 100 },
        ],
      }),
    );
    assert.equal(out.totals.count, 0);
    assert.equal(out.totals.km, 0);
    assert.equal(out.totals.costPerKm, null);
  });
});
