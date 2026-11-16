import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cautionChargeLabels, cautionParcelsToEmit, matchCautionCharges } from "./caution-plan";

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

describe("cautionParcelsToEmit", () => {
  const rows = [
    { amount: 500, dueDate: "2026-11-13" },
    { amount: 100, dueDate: "2026-11-23" },
    { amount: 100, dueDate: "2026-11-30" },
  ];
  it("only the next ones, up to 3 days ahead", () => {
    assert.deepEqual(
      cautionParcelsToEmit(rows, [true, false, false], "2026-11-20", 3).map((r) => r.dueDate),
      ["2026-11-23"],
    );
  });
  it("overdue and never charged is left to the team", () => {
    assert.deepEqual(cautionParcelsToEmit(rows, [false, false, false], "2026-11-15", 3), []);
  });
  it("already charged is not emitted again", () => {
    assert.deepEqual(cautionParcelsToEmit(rows, [true, true, false], "2026-11-22", 3), []);
  });
});

describe("cautionChargeLabels", () => {
  // LOC-NZU81KKV: the entry listed last in the rental, every parcel with the same typed label.
  const daniel = [
    { label: "Caução + Parcela Semanal", amount: 100, dueDate: "2026-11-23" },
    { label: "Caução + Parcela Semanal", amount: 100, dueDate: "2026-11-30" },
    { label: "Caução + Parcela Semanal", amount: 100, dueDate: "2026-12-07" },
    { label: "Caução + Parcela Semanal", amount: 100, dueDate: "2026-12-14" },
    { label: "Entrada Principal", amount: 500, dueDate: "2026-11-13" },
  ];
  it("entry paid: it is the Entrada and the parcels count 1/4..4/4", () => {
    assert.deepEqual(
      cautionChargeLabels(daniel, [{ amount: 500, dueDate: "2026-11-13", status: "RECEIVED" }]),
      ["Parcela 1/4", "Parcela 2/4", "Parcela 3/4", "Parcela 4/4", "Entrada"],
    );
  });
  it("entry not paid: it counts as a parcel, 1/5", () => {
    assert.deepEqual(cautionChargeLabels(daniel, []), [
      "Parcela 2/5",
      "Parcela 3/5",
      "Parcela 4/5",
      "Parcela 5/5",
      "Parcela 1/5 (entrada)",
    ]);
  });
  it("entry charged but still open counts as a parcel too", () => {
    assert.equal(
      cautionChargeLabels(daniel, [{ amount: 500, dueDate: "2026-11-13", status: "PENDING" }])[4],
      "Parcela 1/5 (entrada)",
    );
  });
  it("equal parcels without an entry: plain numbering", () => {
    assert.deepEqual(
      cautionChargeLabels(
        [
          { label: "x", amount: 150, dueDate: "2026-11-16" },
          { label: "x", amount: 150, dueDate: "2026-11-23" },
        ],
        [],
      ),
      ["Parcela 1/2", "Parcela 2/2"],
    );
  });
  it("a single charge has no label", () => {
    assert.deepEqual(cautionChargeLabels([{ label: "Caução", amount: 650, dueDate: "2026-08-01" }], []), [null]);
  });
});
