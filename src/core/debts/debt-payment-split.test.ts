import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitDebtPayment } from "./debt-payment-split";

describe("splitDebtPayment", () => {
  it("o que passa da parcela vira multa/juros", () => {
    assert.deepEqual(splitDebtPayment({ amount: 609.67, installmentDue: 587.15 }), {
      surcharge: 22.52,
      surchargeAuto: true,
      excess: 22.52,
    });
  });

  it("valor igual ou menor que a parcela: sem multa", () => {
    assert.deepEqual(splitDebtPayment({ amount: 587.15, installmentDue: 587.15 }), {
      surcharge: 0,
      surchargeAuto: false,
      excess: 0,
    });
    assert.equal(splitDebtPayment({ amount: 300, installmentDue: 587.15 }).surcharge, 0);
  });

  it("o que a pessoa digitou vence (inclusive zero)", () => {
    assert.deepEqual(splitDebtPayment({ amount: 609.67, installmentDue: 587.15, surcharge: 10 }), {
      surcharge: 10,
      surchargeAuto: false,
      excess: 22.52,
    });
    assert.equal(splitDebtPayment({ amount: 609.67, installmentDue: 587.15, surcharge: 0 }).surcharge, 0);
  });

  it("'outro valor' (sem parcela): nada é presumido", () => {
    assert.deepEqual(splitDebtPayment({ amount: 1000, installmentDue: null }), {
      surcharge: 0,
      surchargeAuto: false,
      excess: 0,
    });
  });

  it("conta em centavos (sem resto de float)", () => {
    assert.equal(splitDebtPayment({ amount: 0.3, installmentDue: 0.1 }).surcharge, 0.2);
  });
});
