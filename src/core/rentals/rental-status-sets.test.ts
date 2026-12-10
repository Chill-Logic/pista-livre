import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CLOSED_RENTAL_STATUSES,
  LIVE_RENTAL_STATUSES,
  PRE_HANDOVER_RENTAL_STATUSES,
  REAL_RENTAL_STATUSES,
  isLiveRental,
  isRealRental,
} from "./rental-status-sets";
import { RENTAL_STATUSES } from "./rental.entity";

describe("conjuntos de situação da locação", () => {
  it("toda situação é rascunho, viva ou encerrada — sem buraco nem sobreposição", () => {
    for (const s of RENTAL_STATUSES) {
      const where = [s === "DRAFT", LIVE_RENTAL_STATUSES.includes(s), CLOSED_RENTAL_STATUSES.includes(s)].filter(Boolean);
      assert.equal(where.length, 1, s);
    }
  });

  it("antes da retirada = viva sem a ACTIVE", () => {
    assert.deepEqual([...PRE_HANDOVER_RENTAL_STATUSES, "ACTIVE"].sort(), [...LIVE_RENTAL_STATUSES].sort());
  });

  it("real = viva ou devolvida; rascunho, cancelada e desistência não", () => {
    assert.equal(isRealRental("RETURNED"), true);
    assert.equal(isLiveRental("RETURNED"), false);
    for (const s of ["DRAFT", "CANCELLED", "WITHDRAWN"]) assert.equal(isRealRental(s), false);
    assert.equal(REAL_RENTAL_STATUSES.length, LIVE_RENTAL_STATUSES.length + 1);
  });
});
