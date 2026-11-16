import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cardAnticipationOrDefault,
  cardFeeBandsOrDefault,
  parseCardAnticipation,
  parseCardFeeBands,
} from "./card-fee-config";
import { CARD_FEE_BANDS, cardInstallmentOptions } from "./payment-link.entity";

describe("tabela de juros do cartão (Configurações)", () => {
  it("aceita faixas contíguas a partir de 1× e ordena", () => {
    const bands = parseCardFeeBands([
      { from: 2, to: 10, percent: 4, fixedPerInstallment: 0.49 },
      { from: 1, to: 1, percent: 2.99, fixedPerInstallment: 0 },
    ]);
    assert.deepEqual(
      bands.map((b) => b.from),
      [1, 2],
    );
    assert.equal(cardInstallmentOptions(1000, bands).length, 10);
  });

  it("barra buraco, sobreposição, começo fora de 1× e mais de 21×", () => {
    assert.throws(
      () =>
        parseCardFeeBands([
          { from: 1, to: 1, percent: 0, fixedPerInstallment: 0 },
          { from: 3, to: 6, percent: 3, fixedPerInstallment: 0 },
        ]),
      /emendar/,
    );
    assert.throws(
      () =>
        parseCardFeeBands([
          { from: 1, to: 3, percent: 0, fixedPerInstallment: 0 },
          { from: 3, to: 6, percent: 3, fixedPerInstallment: 0 },
        ]),
      /emendar/,
    );
    assert.throws(
      () =>
        parseCardFeeBands([
          { from: 2, to: 6, percent: 3, fixedPerInstallment: 0 },
        ]),
      /começa em 1×/,
    );
    assert.throws(
      () =>
        parseCardFeeBands([
          { from: 1, to: 24, percent: 3, fixedPerInstallment: 0 },
        ]),
      /até 21×/,
    );
    assert.throws(() => parseCardFeeBands([]), /ao menos uma/);
  });

  it("barra percentual e taxa fora do razoável", () => {
    assert.throws(
      () =>
        parseCardFeeBands([
          { from: 1, to: 1, percent: 45, fixedPerInstallment: 0 },
        ]),
      /0% a 30%/,
    );
    assert.throws(
      () =>
        parseCardFeeBands([
          { from: 1, to: 1, percent: 1, fixedPerInstallment: -1 },
        ]),
      /R\$ 0 a R\$ 10/,
    );
  });

  it("sem tabela guardada (ou guardada quebrada) vale a padrão", () => {
    assert.equal(cardFeeBandsOrDefault(null), CARD_FEE_BANDS);
    assert.equal(cardFeeBandsOrDefault([{ from: 5 }]), CARD_FEE_BANDS);
  });
});

describe("antecipação (Configurações)", () => {
  it("vazio vira 0; arredonda em 2 casas", () => {
    assert.deepEqual(parseCardAnticipation({}), { single: 0, installments: 0 });
    assert.deepEqual(
      parseCardAnticipation({ single: "1.254", installments: 1.7 }),
      { single: 1.25, installments: 1.7 },
    );
  });

  it("recusa negativo e acima de 10% ao mês", () => {
    assert.throws(() => parseCardAnticipation({ single: -1 }), /à vista/);
    assert.throws(
      () => parseCardAnticipation({ installments: 11 }),
      /parcelada/,
    );
  });

  it("guardado inválido = não embute", () => {
    assert.deepEqual(cardAnticipationOrDefault(null), {
      single: 0,
      installments: 0,
    });
    assert.deepEqual(cardAnticipationOrDefault({ single: "x" }), {
      single: 0,
      installments: 0,
    });
  });
});
