import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { ONE_OPEN_RENTAL_INDEX, isOpenRentalConflict } from "./rental-write-errors";

const p2002 = (target: unknown) =>
  new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "test",
    meta: { target },
  });

describe("isOpenRentalConflict", () => {
  it("recognizes the partial unique index by name or by column", () => {
    assert.equal(isOpenRentalConflict(p2002(ONE_OPEN_RENTAL_INDEX)), true);
    assert.equal(isOpenRentalConflict(p2002(["vehicleId"])), true);
  });

  it("ignores the other unique (code) and other errors", () => {
    assert.equal(isOpenRentalConflict(p2002(["code"])), false);
    assert.equal(isOpenRentalConflict(new Error("x")), false);
  });
});
