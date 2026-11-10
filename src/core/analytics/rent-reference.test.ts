import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rentReferences, type RentReferenceRental } from "./rent-reference";

const factor2026 = { id: "v1", modelId: "factor", year: 2026, categoryId: "passageiro" };
const factor2025 = { id: "v2", modelId: "factor", year: 2025, categoryId: "passageiro" };
const fan2026 = { id: "v3", modelId: "fan", year: 2026, categoryId: "passageiro" };
const brandNew = { id: "v4", modelId: "factor", year: 2026, categoryId: "passageiro" };
const carro = { id: "v5", modelId: "onix", year: 2024, categoryId: "hatch" };

const rental = (patch: Partial<RentReferenceRental>): RentReferenceRental => ({
  vehicleId: "v1",
  status: "RETURNED",
  startDate: new Date("2026-01-01"),
  rate: 400,
  ratePeriod: "WEEKLY",
  ...patch,
});

describe("rentReferences", () => {
  it("prefers the vehicle's active rental, then its latest", () => {
    const refs = rentReferences(
      [factor2026],
      [
        rental({ startDate: new Date("2026-05-01"), rate: 450 }),
        rental({ status: "ACTIVE", startDate: new Date("2026-03-01"), rate: 430 }),
      ],
    );
    assert.deepEqual(refs.get("v1"), { weeklyRent: 430, source: "active" });
    const lastOnly = rentReferences([factor2026], [rental({ rate: 410 })]);
    assert.deepEqual(lastOnly.get("v1"), { weeklyRent: 410, source: "last" });
  });

  it("never rented: the latest rental of a similar vehicle", () => {
    const rentals = [
      rental({ vehicleId: "v1", startDate: new Date("2026-02-01"), rate: 420 }),
      rental({ vehicleId: "v1", startDate: new Date("2026-06-01"), rate: 460 }),
      rental({ vehicleId: "v2", startDate: new Date("2026-09-01"), rate: 380 }),
      rental({ vehicleId: "v3", startDate: new Date("2026-10-01"), rate: 350 }),
    ];
    const refs = rentReferences([factor2026, factor2025, fan2026, brandNew], rentals);
    // Same model + year beats a more recent one of another year or model.
    assert.deepEqual(refs.get("v4"), { weeklyRent: 460, source: "same_model_year" });
  });

  it("falls back to the same model, then the same category", () => {
    const sameModel = rentReferences(
      [factor2025, brandNew],
      [rental({ vehicleId: "v2", rate: 380 })],
    );
    assert.deepEqual(sameModel.get("v4"), { weeklyRent: 380, source: "same_model" });
    const sameCategory = rentReferences(
      [fan2026, brandNew],
      [rental({ vehicleId: "v3", rate: 50, ratePeriod: "DAILY" })],
    );
    assert.deepEqual(sameCategory.get("v4"), { weeklyRent: 350, source: "same_category" });
  });

  it("drafts and deals that didn't go ahead set no price", () => {
    const refs = rentReferences(
      [factor2026, brandNew, carro],
      [
        rental({ status: "DRAFT", rate: 999 }),
        rental({ status: "CANCELLED", rate: 999 }),
        rental({ status: "WITHDRAWN", rate: 999 }),
      ],
    );
    assert.equal(refs.size, 0);
  });
});
