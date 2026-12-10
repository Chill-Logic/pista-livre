import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CONTRACT_PERIODS_PER_MONTH,
  CONTRACT_WEEKS_PER_MONTH,
  CONTRACT_WEEKS_PER_PERIOD,
  PROJECTION_WEEKS_PER_MONTH,
  toProjectionWeeklyRate,
} from "./period-conversions";

// The numbers are the owner's decision: these tests pin them so nobody
// "unifies" the two conventions by accident.
describe("period conversions", () => {
  it("contract: a month is 52/12 weeks (≈4.33)", () => {
    assert.equal(CONTRACT_WEEKS_PER_MONTH, 52 / 12);
    assert.equal(CONTRACT_WEEKS_PER_PERIOD.MONTHLY, 52 / 12);
    assert.equal(CONTRACT_WEEKS_PER_PERIOD.DAILY, 1 / 7);
    assert.equal(CONTRACT_WEEKS_PER_PERIOD.YEARLY, 52);
  });
  it("contract: a daily rent counts 26 days a month (Sunday off)", () => {
    assert.equal(CONTRACT_PERIODS_PER_MONTH.DAILY, 26);
    assert.equal(CONTRACT_PERIODS_PER_MONTH.WEEKLY, 52 / 12);
  });
  it("projections: a month is 4 weeks (conservative)", () => {
    assert.equal(PROJECTION_WEEKS_PER_MONTH, 4);
    assert.equal(toProjectionWeeklyRate(1800, "MONTHLY"), 450);
    assert.equal(toProjectionWeeklyRate(70, "DAILY"), 490);
    assert.equal(toProjectionWeeklyRate(4800, "YEARLY"), 100);
  });
});
