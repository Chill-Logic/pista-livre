import { test } from "node:test";
import assert from "node:assert/strict";
import { isPaymentOverdue, openStatusOn } from "./overdue";

const today = new Date("2026-12-09T00:00:00Z");

test("due today is on time; due yesterday is overdue", () => {
  assert.equal(isPaymentOverdue({ status: "PENDING", dueDate: new Date("2026-12-09T00:00:00Z") }, today), false);
  assert.equal(isPaymentOverdue({ status: "PENDING", dueDate: new Date("2026-12-08T00:00:00Z") }, today), true);
});

test("provider's OVERDUE counts; paid never does", () => {
  assert.equal(isPaymentOverdue({ status: "OVERDUE", dueDate: new Date("2026-12-20T00:00:00Z") }, today), true);
  assert.equal(isPaymentOverdue({ status: "RECEIVED", dueDate: new Date("2026-11-01T00:00:00Z") }, today), false);
  assert.equal(isPaymentOverdue({ status: "PENDING", dueDate: null }, today), false);
});

test("open status by date", () => {
  assert.equal(openStatusOn("2026-12-01", today), "OVERDUE");
  assert.equal(openStatusOn("2026-12-09", today), "PENDING");
});
