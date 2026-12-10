import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cautionEmitOn,
  cautionChargeDue,
  cautionChargeLabels,
  cautionParcelsToEmit,
  matchCautionCharges,
  planCautionCharges,
} from "./caution-plan";
import type { Rental } from "./rental.entity";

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

describe("caução vence no próximo dia útil (mesma regra do aluguel)", () => {
  it("feriado e domingo andam; dia útil e sábado ficam", () => {
    assert.equal(cautionChargeDue("2026-11-20"), "2026-11-21"); // Consciência Negra (sexta) → sábado
    assert.equal(cautionChargeDue("2026-11-22"), "2026-11-23"); // domingo → segunda
    assert.equal(cautionChargeDue("2026-11-27"), "2026-11-27"); // sexta útil
    assert.equal(cautionChargeDue("2026-11-28"), "2026-11-28"); // sábado
  });

  it("o plano guarda a data do contrato e o dia em que a cobrança vence", () => {
    const rental = {
      cautionType: "INSTALLMENTS",
      cautionInstallments: [
        { label: "Entrada", amount: 500, dueDate: "2026-11-13" },
        { label: "Parcela", amount: 100, dueDate: "2026-11-20" },
        { label: "Parcela", amount: 100, dueDate: "2026-11-27" },
      ],
    } as unknown as Rental;
    assert.deepEqual(
      planCautionCharges(rental).map((i) => [i.dueDate, i.chargeDueDate]),
      [
        ["2026-11-13", "2026-11-13"],
        ["2026-11-20", "2026-11-21"],
        ["2026-11-27", "2026-11-27"],
      ],
    );
  });

  it("semanal no dia do feriado também anda", () => {
    const rental = {
      cautionType: "WEEKLY",
      cautionTotal: 200,
      cautionInstallmentValue: 100,
      cautionWeekday: 5,
      startDate: new Date("2026-11-16T00:00:00Z"),
    } as unknown as Rental;
    assert.deepEqual(
      planCautionCharges(rental).map((i) => i.chargeDueDate),
      ["2026-11-21", "2026-11-27"],
    );
  });

  it("a automação olha o dia em que vence, não a data do plano", () => {
    const rows = [{ amount: 100, dueDate: "2026-11-20", chargeDueDate: "2026-11-21" }];
    // Dia 21 ainda pode sair (vence hoje), mesmo com a data do plano no passado.
    assert.equal(cautionParcelsToEmit(rows, [false], "2026-11-21", 3).length, 1);
  });

  it("cobrança empurrada (referente à data do plano) conta como a parcela daquele dia", () => {
    const plan = [
      { amount: 100, dueDate: "2026-11-20" },
      { amount: 100, dueDate: "2026-11-27" },
    ];
    // Quem chama passa o "referente a" (2026-11-20), não o vencimento (21).
    assert.deepEqual(
      matchCautionCharges(plan, [{ amount: 100, dueDate: "2026-11-20", status: "PENDING" }]),
      [true, false],
    );
  });
});

describe("caução automática: quando a parcela sai (emitOn)", () => {
  it("3 dias antes do vencimento", () => {
    assert.equal(cautionEmitOn({ dueDate: "2026-12-20" }, false, "2026-12-09"), "2026-12-17");
  });
  it("perto demais: sai hoje (próxima rodada)", () => {
    assert.equal(cautionEmitOn({ dueDate: "2026-12-10" }, false, "2026-12-09"), "2026-12-09");
  });
  it("conta do dia em que cai (domingo/feriado empurrado)", () => {
    assert.equal(cautionEmitOn({ dueDate: "2026-12-20", chargeDueDate: "2026-12-21" }, false, "2026-12-09"), "2026-12-18");
  });
  it("já cobrada ou já vencida: a automação não emite", () => {
    assert.equal(cautionEmitOn({ dueDate: "2026-12-20" }, true, "2026-12-09"), null);
    assert.equal(cautionEmitOn({ dueDate: "2026-12-08" }, false, "2026-12-09"), null);
  });
});
