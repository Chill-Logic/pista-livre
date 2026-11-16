import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contextCandidates, historyKey, type ContextRecord } from "./statement-context";

const rec = (patch: Partial<ContextRecord>): ContextRecord => ({
  kind: "maintenance",
  id: "m1",
  date: "2026-10-10",
  amount: 189,
  direction: "out",
  text: "Manutenção",
  ...patch,
});

describe("contextCandidates", () => {
  it("acha a manutenção de mesmo valor paga dias depois", () => {
    const out = contextCandidates({ date: "2026-10-29", amount: -189 }, [rec({})]);
    assert.equal(out.length, 1);
    assert.equal(out[0].daysApart, 19);
  });

  it("ignora valor diferente, sentido trocado e fora da janela", () => {
    const records = [
      rec({ id: "valor", amount: 190 }),
      rec({ id: "sentido", direction: "in" }),
      rec({ id: "longe", date: "2026-08-01" }),
      rec({ id: "reembolso-longe", kind: "reimbursement", date: "2026-10-20" }),
    ];
    assert.equal(contextCandidates({ date: "2026-10-29", amount: -189 }, records).length, 0);
  });

  it("ordena do mais próximo para o mais longe", () => {
    const out = contextCandidates({ date: "2026-10-29", amount: -876.2 }, [
      rec({ id: "a", kind: "debt_payment", date: "2026-10-27", amount: 876.2 }),
      rec({ id: "b", kind: "expense", date: "2026-10-29", amount: 876.2 }),
    ]);
    assert.deepEqual(out.map((r) => r.id), ["b", "a"]);
  });

  it("recebimento casa com registro de entrada", () => {
    const out = contextCandidates({ date: "2026-10-28", amount: 85 }, [
      rec({ id: "pix", kind: "rent_receipt", direction: "in", amount: 85, date: "2026-10-28" }),
    ]);
    assert.equal(out[0]?.id, "pix");
  });
});

describe("historyKey", () => {
  it("junta lançamentos da mesma contraparte apesar dos números", () => {
    assert.equal(
      historyKey("Taxa de notificação por WhatsApp da cobrança 953227880 Daniel"),
      historyKey("Taxa de notificação por WhatsApp da cobrança 948942633 Daniel"),
    );
    assert.equal(historyKey("Pix enviado — Bom Preco Moto Pecas"), "pix enviado bom preco moto pecas");
  });
});
