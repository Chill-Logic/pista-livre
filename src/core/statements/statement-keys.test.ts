import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indexAnnotations, interLineKeys, interStableKey, interTransactionKey } from "./statement.entity";

const t = (patch: Record<string, unknown> = {}) => ({
  date: "2026-12-05",
  type: "PIX",
  operation: "C" as const,
  amount: 100,
  title: "Pix recebido",
  description: "Fulano",
  ...patch,
});

describe("interStableKey", () => {
  it("prefere o idTransacao, depois o endToEndId", () => {
    assert.equal(interStableKey({ transactionId: "123", endToEndId: "E1" }), "inter:123");
    assert.equal(interStableKey({ transactionId: null, endToEndId: "E1" }), "inter:e2e:E1");
    assert.equal(interStableKey({ transactionId: " ", endToEndId: null }), null);
  });
});

describe("interLineKeys", () => {
  it("sem id: a chave é a composta de sempre, com a ocorrência", () => {
    const keys = interLineKeys([t(), t()]);
    assert.deepEqual(keys, [
      { key: interTransactionKey(t(), 0), legacyKey: null },
      { key: interTransactionKey(t(), 1), legacyKey: null },
    ]);
  });

  it("com id: a chave é a estável e a composta fica como antiga", () => {
    const keys = interLineKeys([t({ transactionId: "a" }), t({ transactionId: "b" })]);
    assert.deepEqual(keys, [
      { key: "inter:a", legacyKey: interTransactionKey(t(), 0) },
      { key: "inter:b", legacyKey: interTransactionKey(t(), 1) },
    ]);
  });

  it("id repetido na mesma resposta não junta duas linhas numa chave", () => {
    const keys = interLineKeys([t({ transactionId: "a" }), t({ transactionId: "a", amount: 5 })]);
    assert.equal(keys[0].key, "inter:a");
    assert.equal(keys[1].key, "inter:a#1");
  });

  it("a chave composta não muda de fórmula (o que está gravado depende dela)", () => {
    assert.equal(interTransactionKey(t(), 2), "2026-12-05|C|10000|PIX|Pix recebido|Fulano#2");
  });
});

describe("indexAnnotations", () => {
  const find = indexAnnotations([
    { id: "old", transactionKey: "L1", legacyKey: null },
    { id: "adopted", transactionKey: "inter:x", legacyKey: "L2" },
    { id: "both-new", transactionKey: "inter:y", legacyKey: null },
    { id: "both-old", transactionKey: "L3", legacyKey: null },
  ]);
  it("acha pela chave atual, pela antiga e pela antiga guardada na nota", () => {
    assert.equal(find({ key: "inter:z", legacyKey: "L1" })?.id, "old");
    assert.equal(find({ key: "L2", legacyKey: null })?.id, "adopted");
    assert.equal(find({ key: "inter:x", legacyKey: "L2" })?.id, "adopted");
    assert.equal(find({ key: "inter:y", legacyKey: "L3" })?.id, "both-new");
    assert.equal(find({ key: "inter:w", legacyKey: "L9" }), undefined);
  });
});
