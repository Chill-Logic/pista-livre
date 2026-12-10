import { test } from "node:test";
import assert from "node:assert/strict";
import { RentReceiptService } from "./rent-receipt.service";
import type { Payment } from "../payments/payment.entity";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

function charge(p: Partial<Payment>): Payment {
  return {
    id: "c1",
    rentalId: "r1",
    customerId: "cu1",
    purpose: "RENT",
    provider: "manual",
    status: "RECEIVED",
    amount: 100,
    paidValue: 100,
    netValue: 100,
    paidAt: day("2026-12-01"),
    settledByReceipt: true,
    createdAt: day("2026-11-30"),
    ...p,
  } as Payment;
}

function setup(charges: Payment[]) {
  const updates: Record<string, Partial<Payment>> = {};
  const service = new RentReceiptService(
    { listByRental: async () => [] } as never,
    {
      listByRental: async () => charges,
      updateDetails: async (id: string, data: Partial<Payment>) => {
        updates[id] = data;
      },
    } as never,
    {} as never,
    { publish: () => undefined } as never,
    // 22h in Brasília on 09/12 is already 10/12 in UTC: "today" must be 09/12.
    () => new Date("2026-12-10T01:00:00Z"),
  );
  return { service, updates };
}

test("pix removed: a charge whose due date passed goes back to OVERDUE, not PENDING", async () => {
  const t = setup([charge({ id: "old", dueDate: day("2026-12-01") })]);
  await t.service.reallocate("r1");
  assert.equal(t.updates.old.status, "OVERDUE");
  assert.equal(t.updates.old.paidValue, null);
  assert.equal(t.updates.old.settledByReceipt, false);
});

test("due today (Brasília) is still on time: back to PENDING", async () => {
  const t = setup([charge({ id: "today", dueDate: day("2026-12-09") })]);
  await t.service.reallocate("r1");
  assert.equal(t.updates.today.status, "PENDING");
});
