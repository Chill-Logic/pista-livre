import assert from "node:assert/strict";
import { test } from "node:test";
import { reimbursementRequestedBody } from "./reimbursement-notice";

test("aviso do reembolso: cliente, locação, placa, valor, motivo, anexos e vínculo", () => {
  const body = reimbursementRequestedBody({
    customerName: "Rafael Araujo Guimaraes",
    rentalCode: "LOC-O45TWLJQ",
    plate: "ABC1D23",
    amount: 52,
    reason: "A troca de óleo do mesmo no tempo requerido",
    files: 3,
    maintenance: null,
  });
  assert.equal(
    body,
    'Rafael Araujo Guimaraes · LOC-O45TWLJQ · ABC1D23 · R$\u00a052,00\n"A troca de óleo do mesmo no tempo requerido" · 3 anexos\nSem manutenção vinculada',
  );
  assert.ok(!/validad/i.test(body), "nunca diz que o pix foi validado");
});

test("aviso do reembolso: manutenção vinculada, 1 anexo, motivo longo cortado", () => {
  const body = reimbursementRequestedBody({
    customerName: null,
    rentalCode: null,
    plate: null,
    amount: 10,
    reason: "x".repeat(200),
    files: 1,
    maintenance: { performedAt: new Date("2026-11-20T00:00:00Z"), services: ["Troca de fluidos"] },
  });
  const [head, middle, link] = body.split("\n");
  assert.equal(head, "Um cliente · R$\u00a010,00");
  assert.ok(middle.endsWith("…\" · 1 anexo"));
  assert.equal(link, "Manutenção vinculada: 20/11/2026 · Troca de fluidos");
});
