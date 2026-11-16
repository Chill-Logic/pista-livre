import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchCautionCharges } from "./caution-plan";

const plan = [
  { amount: 500, dueDate: "2026-11-13" },
  { amount: 100, dueDate: "2026-11-23" },
  { amount: 100, dueDate: "2026-11-30" },
];

describe("matchCautionCharges", () => {
  it("nothing charged yet", () => {
    assert.deepEqual(matchCautionCharges(plan, []), [false, false, false]);
  });
  it("same day counts, whatever the amount", () => {
    assert.deepEqual(
      matchCautionCharges(plan, [{ amount: 470, dueDate: "2026-11-13", status: "RECEIVED" }]),
      [true, false, false],
    );
  });
  it("charged on another day: matched by the amount (the fixed deposit charged weeks later)", () => {
    assert.deepEqual(
      matchCautionCharges([{ amount: 650, dueDate: "2026-08-01" }], [
        { amount: 650, dueDate: "2026-08-29", status: "OVERDUE" },
      ]),
      [true],
    );
  });
  it("each charge covers one row only, earliest first", () => {
    assert.deepEqual(
      matchCautionCharges(plan, [{ amount: 100, dueDate: "2026-11-24", status: "PENDING" }]),
      [false, true, false],
    );
  });
  it("refunded or failed charges do not count", () => {
    assert.deepEqual(
      matchCautionCharges(plan, [{ amount: 500, dueDate: "2026-11-13", status: "REFUNDED" }]),
      [false, false, false],
    );
  });
});
