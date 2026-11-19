import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Rental } from "./rental.entity";
import { buildRentLedger } from "./rent-ledger";
import { reconcileRent } from "./rent-reconciliation";
import { buildRentStatement } from "./rent-statement";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

// Semanal de R$ 450 desde 13/06, sem data de fim (como a LOC-AZ32W9NJ).
const base = {
  id: "r1",
  startDate: day("2026-06-12"),
  endDate: null,
  handoverAt: day("2026-06-13"),
  rate: 450,
  ratePeriod: "WEEKLY",
  rentBillingTiming: "CYCLE_END",
  billingSkipWeekdays: [],
  billingWaivedDays: [],
  rentCredits: [],
  rateSegments: [],
  rentReconcileFrom: null,
} as unknown as Rental;

const today = day("2026-11-19");
const withStatus = (status: Rental["status"]) => ({ ...base, status }) as Rental;

describe("locação cancelada/desistida não gera aluguel", () => {
  it("ativa sem fim conta até hoje (controle)", () => {
    assert.ok((reconcileRent({ rental: withStatus("ACTIVE"), charges: [], today })?.balance ?? 0) > 0);
  });

  for (const status of ["CANCELLED", "WITHDRAWN"] as const) {
    it(`${status}: sem razão, acerto nem extrato`, () => {
      const rental = withStatus(status);
      assert.equal(buildRentLedger({ rental, charges: [], today }), null);
      assert.equal(reconcileRent({ rental, charges: [], today }), null);
      assert.equal(buildRentStatement({ rental, charges: [], today }), null);
    });
  }
});
