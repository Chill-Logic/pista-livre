import { test } from "node:test";
import assert from "node:assert/strict";
import { chargeSituation, pixView } from "./charge-situation";

const amounts = (isPaid: boolean, shortfall = 0) => ({ isPaid, shortfall });
// 22h in Brasília on 09/12 (already 10/12 in UTC).
const NIGHT = new Date("2026-12-10T01:00:00Z");

test("paid, partial", () => {
  assert.equal(chargeSituation({ amounts: amounts(true), status: "RECEIVED", dueDate: "2026-12-01" }, NIGHT), "paid");
  assert.equal(chargeSituation({ amounts: amounts(true, 31.25), status: "RECEIVED", dueDate: "2026-12-01" }, NIGHT), "partial");
});

test("due today in Brasília is open even at night (server already on tomorrow)", () => {
  assert.equal(chargeSituation({ amounts: amounts(false), status: "PENDING", dueDate: "2026-12-09" }, NIGHT), "open");
  assert.equal(chargeSituation({ amounts: amounts(false), status: "PENDING", dueDate: "2026-12-08" }, NIGHT), "overdue");
  assert.equal(chargeSituation({ amounts: amounts(false), status: "OVERDUE", dueDate: "2026-12-20" }, NIGHT), "overdue");
  assert.equal(chargeSituation({ amounts: amounts(false), status: "PENDING", dueDate: null }, NIGHT), "open");
});

test("pix expiration is Brasília wall-clock time", () => {
  const pix = { encodedImage: "x", payload: "y", expirationDate: "2026-12-09 23:59:59" };
  // 22h in Brasília: still valid (read as UTC it would look expired).
  assert.equal(pixView(pix, NIGHT)?.expired, false);
  assert.equal(pixView(pix, NIGHT)?.expiresAt, "2026-12-10T02:59:59.000Z");
  assert.equal(pixView(pix, new Date("2026-12-10T03:00:00Z"))?.expired, true);
  assert.equal(pixView({ ...pix, expirationDate: null }, NIGHT)?.expired, false);
  assert.equal(pixView(null), null);
});
