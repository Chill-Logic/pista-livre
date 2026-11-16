import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dueDayFor } from "./business-day";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("dueDayFor (vence no PRÓXIMO dia útil, como os bancos)", () => {
  it("dia comum fica onde está", () => {
    assert.equal(iso(dueDayFor(day("2026-11-19"))), "2026-11-19");
  });
  it("Consciência Negra (sexta, 20/11/2026) vence no sábado 21/11", () => {
    assert.equal(iso(dueDayFor(day("2026-11-20"))), "2026-11-21");
  });
  it("domingo vence na segunda", () => {
    assert.equal(iso(dueDayFor(day("2026-11-22"))), "2026-11-23");
  });
  it("domingo que também é feriado (15/11/2026) vence na segunda 16/11", () => {
    assert.equal(iso(dueDayFor(day("2026-11-15"))), "2026-11-16");
  });
  it("Sexta-feira Santa (26/03/2027) vence no sábado 27/03", () => {
    assert.equal(iso(dueDayFor(day("2027-03-26"))), "2027-03-27");
  });
  it("Natal num sábado (25/12/2027) vence na segunda 27/12 (domingo pula)", () => {
    assert.equal(iso(dueDayFor(day("2027-12-25"))), "2027-12-27");
  });
});
