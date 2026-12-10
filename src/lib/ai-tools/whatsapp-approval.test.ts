import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  approvalCodeOf,
  approvalFooter,
  decideApproval,
  isAffirmativeReply,
  normalizeApproval,
} from "./whatsapp-approval";

const now = new Date("2026-12-09T15:00:00Z");
const later = new Date("2026-12-09T15:08:00Z");
const earlier = new Date("2026-12-09T14:59:00Z");
const karina = "u-karina";
const one = [{ id: "act-1", userId: karina, expiresAt: later }];

describe("WhatsApp: aprovação decidida pelo sistema", () => {
  it('"pronto, pode montar" NÃO confirma (caso real) e descarta a proposta', () => {
    const d = decideApproval("pronto, pode montar", one, { userId: karina }, now);
    assert.deepEqual(d.confirm, []);
    assert.deepEqual(d.discard, ["act-1"]);
  });

  it('"sim" da própria pessoa confirma', () => {
    assert.deepEqual(decideApproval("sim", one, { userId: karina }, now), { confirm: ["act-1"], discard: [] });
    assert.deepEqual(decideApproval("Sim!", one, { userId: karina }, now).confirm, ["act-1"]);
    assert.deepEqual(decideApproval("  Pode sim. ", one, { userId: karina }, now).confirm, ["act-1"]);
    assert.deepEqual(decideApproval("Livrinho, confirmo", one, { userId: karina }, now).confirm, ["act-1"]);
    assert.deepEqual(decideApproval("👍🏽", one, { userId: karina }, now).confirm, ["act-1"]);
  });

  it("mensagem de outra pessoa não confirma nem descarta", () => {
    assert.deepEqual(decideApproval("sim", one, { userId: "u-gabriel" }, now), { confirm: [], discard: [] });
  });

  it("proposta expirada não é confirmada", () => {
    const expired = [{ id: "act-1", userId: karina, expiresAt: earlier }];
    assert.deepEqual(decideApproval("sim", expired, { userId: karina }, now), { confirm: [], discard: [] });
  });

  it("o código curto da prévia confirma aquela proposta", () => {
    const two = [...one, { id: "act-2", userId: karina, expiresAt: later }];
    const code = approvalCodeOf("act-2");
    const d = decideApproval(`confirma ${code.toLowerCase()}`, two, { userId: karina }, now);
    assert.deepEqual(d.confirm, ["act-2"]);
    assert.deepEqual(d.discard, ["act-1"]);
  });

  it("negação com o código não confirma", () => {
    const code = approvalCodeOf("act-1");
    assert.deepEqual(decideApproval(`não ${code}`, one, { userId: karina }, now).confirm, []);
  });

  it("frases parecidas com sim não confirmam", () => {
    for (const text of ["sim, mas troca o valor", "manda bala", "pode fazer", "ok obrigado", "isso mesmo, e o km?", "s/n"]) {
      assert.deepEqual(decideApproval(text, one, { userId: karina }, now).confirm, [], text);
    }
  });

  it('"sim" com várias: a respondida, senão todas', () => {
    const two = [...one, { id: "act-2", userId: karina, expiresAt: later }];
    assert.deepEqual(decideApproval("sim", two, { userId: karina }, now, ["act-2"]), { confirm: ["act-2"], discard: ["act-1"] });
    assert.deepEqual(decideApproval("sim", two, { userId: karina }, now).confirm, ["act-1", "act-2"]);
  });

  it("normaliza acento, pontuação, menção e áudio transcrito", () => {
    assert.equal(normalizeApproval("@5521999 Sím!!!"), "sim");
    assert.equal(normalizeApproval("(áudio) Isso."), "isso");
    assert.equal(isAffirmativeReply("OK 🙂"), true);
    assert.equal(isAffirmativeReply("não"), false);
  });

  it("o código tem 2 letras e 2 dígitos e é estável", () => {
    assert.match(approvalCodeOf("abc"), /^[A-Z]{2}[2-9]{2}$/);
    assert.equal(approvalCodeOf("abc"), approvalCodeOf("abc"));
  });

  it("o rodapé diz como confirmar em palavras fixas", () => {
    assert.equal(approvalFooter([]), "");
    assert.match(approvalFooter([{ id: "act-1", summary: "x" }]), new RegExp(`\\*sim\\*.*\\*${approvalCodeOf("act-1")}\\*`));
    assert.match(approvalFooter([{ id: "a", summary: "A" }, { id: "b", summary: "B" }]), /confirmar todas/);
  });
});
