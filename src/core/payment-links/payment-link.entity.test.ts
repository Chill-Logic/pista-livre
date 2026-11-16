import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cardInstallmentOption,
  cardInstallmentOptions,
  paymentLinkExpiry,
  paymentLinkState,
} from "./payment-link.entity";

describe("juros do cartão (taxas da Dalila)", () => {
  it("à vista no cartão não repassa taxa", () => {
    const o = cardInstallmentOption(1048.59, 1);
    assert.equal(o.total, 1048.59);
    assert.equal(o.interest, 0);
  });

  it("2 a 6×: 3,49% + R$ 0,49 por parcela, sem o líquido ficar abaixo do saldo", () => {
    const o = cardInstallmentOption(1000, 3);
    // (1000 + 0,49 × 3) ÷ 0,9651 = 1037,6826… → 1037,69 (para cima)
    assert.equal(o.total, 1037.69);
    const net = o.total * (1 - 0.0349) - 0.49 * 3;
    assert.ok(net >= 1000 - 1e-9, `líquido ${net}`);
  });

  it("7 a 12×: 3,99%", () => {
    const o = cardInstallmentOption(1000, 12);
    assert.equal(o.total, Math.ceil(((1000 + 0.49 * 12) / 0.9601) * 100) / 100);
    assert.equal(o.installments, 12);
  });

  it("parcelas fora da tabela barram", () => {
    assert.throws(() => cardInstallmentOption(100, 13));
    assert.throws(() => cardInstallmentOption(100, 0));
  });

  it("opções param quando a parcela fica abaixo de R$ 5", () => {
    const opts = cardInstallmentOptions(20);
    assert.ok(opts.length >= 1 && opts.length < 12);
    assert.ok(opts.slice(1).every((o) => o.perInstallment >= 5));
    assert.equal(cardInstallmentOptions(1048.59).length, 12);
  });
});

describe("estado do link", () => {
  const now = new Date("2026-11-20T12:00:00Z");
  it("aberto, vencido e encerrados", () => {
    assert.equal(paymentLinkState({ status: "OPEN", expiresAt: new Date("2026-11-23T00:00:00Z") }, now), "OPEN");
    assert.equal(paymentLinkState({ status: "OPEN", expiresAt: new Date("2026-11-19T00:00:00Z") }, now), "EXPIRED");
    assert.equal(paymentLinkState({ status: "PAID", expiresAt: new Date("2026-11-19T00:00:00Z") }, now), "PAID");
  });
  it("vale 7 dias", () => {
    assert.equal(paymentLinkExpiry(now).toISOString(), "2026-11-27T12:00:00.000Z");
  });
});
