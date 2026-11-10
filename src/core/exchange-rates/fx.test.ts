import assert from "node:assert/strict";
import { test } from "node:test";
import { conversionFor, effectiveRate, surchargeFor, toBrl, type FxTable } from "./fx";

const table: FxTable = {
  rates: {
    USD: { currency: "USD", rate: 5.5, quotedAt: new Date("2026-11-10T13:00:00Z"), source: "BCB_PTAX", fetchedAt: new Date() },
  },
  cardSurcharges: new Map([["nubank", 4.38]]),
};

test("reais stay as they are", () => {
  assert.equal(toBrl(table, 100, { currency: "BRL", paymentMethod: "CREDIT_CARD", paymentCardId: "nubank" }), 100);
  assert.equal(conversionFor(table, { currency: "BRL", paymentMethod: null, paymentCardId: null }), null);
});

test("dollar without card: just the rate", () => {
  assert.equal(toBrl(table, 20, { currency: "USD", paymentMethod: "PIX", paymentCardId: null }), 110);
});

test("dollar by card: rate + the card's IOF/spread", () => {
  // 20 × 5,5 × 1,0438 = 114,818 → 114,82
  assert.equal(toBrl(table, 20, { currency: "USD", paymentMethod: "CREDIT_CARD", paymentCardId: "nubank" }), 114.82);
  assert.equal(surchargeFor(table, { currency: "USD", paymentMethod: "DEBIT_CARD", paymentCardId: "nubank" }), 4.38);
});

test("card surcharge only applies to a foreign currency paid by card", () => {
  assert.equal(surchargeFor(table, { currency: "USD", paymentMethod: "BOLETO", paymentCardId: "nubank" }), 0);
  assert.equal(surchargeFor(table, { currency: "USD", paymentMethod: "CREDIT_CARD", paymentCardId: "unknown" }), 0);
});

test("a currency never quoted can't be converted", () => {
  assert.equal(toBrl(table, 10, { currency: "EUR", paymentMethod: null, paymentCardId: null }), null);
});

test("effective rate = reais ÷ foreign amount", () => {
  assert.equal(effectiveRate(114.82, 20), 5.741);
  assert.equal(effectiveRate(100, 0), null);
});
