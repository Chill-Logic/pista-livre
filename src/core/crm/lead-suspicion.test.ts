import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createdBySession, suspectLeadReason } from "./lead-suspicion";

describe("lead suspeito para o que trouxe pelo site", () => {
  it("bloqueio, descarte como inválido ou nota de suspeito", () => {
    assert.equal(suspectLeadReason({ lostReasons: [] }, "OK", true), "Lead bloqueado no site");
    assert.equal(suspectLeadReason({ lostReasons: ["INVALID"] }, "OK", false), "Lead descartado como inválido");
    assert.equal(suspectLeadReason({ lostReasons: [] }, "SUSPECT", false), "Lead com nota de suspeito");
    assert.equal(suspectLeadReason({ lostReasons: ["DUPLICATE"] }, "ATTENTION", false), null);
  });
  it("cliente criado pela sessão × cliente que já existia (CPF digitado)", () => {
    const session = { createdAt: new Date("2026-12-22T12:00:00Z"), submittedAt: new Date("2026-12-22T12:05:00Z") };
    assert.equal(createdBySession(new Date("2026-12-22T12:05:01Z"), session), true);
    assert.equal(createdBySession(new Date("2026-11-01T10:00:00Z"), session), false);
  });
});
