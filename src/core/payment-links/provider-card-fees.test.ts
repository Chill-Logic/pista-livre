import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { providerCardFees, receivedAfterProviderFees, withReceived } from "./provider-card-fees";

const raw = {
  regular: { one: 2.99, upToSix: 3.49, upToTwelve: 3.99, upToTwentyOne: 4.29 },
  discount: { one: 1.99, upToSix: 2.49, upToTwelve: 2.99, upToTwentyOne: 3.29 },
  discountExpiration: "2026-11-18",
  operationValue: 0.49,
  anticipation: { single: 1.25, installments: 1.7 },
};

describe("taxas do Asaas na tela de juros do cartão", () => {
  it("promoção vale até o último dia, inclusive; depois, a de tabela", () => {
    assert.equal(providerCardFees(raw, "2026-11-18").bands[0].percent, 1.99);
    assert.equal(providerCardFees(raw, "2026-11-18").promoUntil, "2026-11-18");
    const after = providerCardFees(raw, "2026-11-19");
    assert.equal(after.bands[0].percent, 2.99);
    assert.equal(after.promoUntil, null);
  });

  it("você recebe: R$ 1.000 à vista com 2,99% + R$ 0,49 = R$ 969,61", () => {
    const bands = providerCardFees(raw, "2026-11-19").bands;
    assert.equal(receivedAfterProviderFees(1000, 1, bands), 969.61);
    // 3× de R$ 1.040: 3,49% + 3 × R$ 0,49
    assert.equal(receivedAfterProviderFees(1040, 3, bands), Math.round((1040 - 36.296 - 1.47) * 100) / 100);
  });

  it("antecipando: tira a antecipação real do Asaas (1 mês no à vista)", () => {
    const fees = providerCardFees(raw, "2026-11-19");
    const [one] = withReceived([{ installments: 1, total: 1000, perInstallment: 1000, interest: 0 }], fees);
    assert.equal(one.received, 969.61);
    // 969,61 − 1,25% de 1.000
    assert.equal(one.receivedAnticipating, 957.11);
  });
});
