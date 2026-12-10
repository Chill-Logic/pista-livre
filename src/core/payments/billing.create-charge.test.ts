import { test } from "node:test";
import assert from "node:assert/strict";
import { BillingService } from "./billing.service";
import type { Payment } from "./payment.entity";
import type { ChargeReservation, CreatePaymentData } from "./payment.repository";
import type { AsaasChargeRef } from "../ports/payment-read.port";
import { ProviderError, ProviderUncertainError } from "../shared/errors";

/** In-memory payments with the reservation semantics of the Prisma repository. */
function fakePayments() {
  const rows = new Map<string, Payment>();
  const reservations = new Map<string, ChargeReservation | null>();
  let n = 0;
  const toPayment = (id: string, d: CreatePaymentData): Payment =>
    ({
      id,
      ...d,
      referenceDate: d.referenceDate ?? null,
      paidValue: d.paidValue ?? null,
      netValue: d.netValue ?? null,
      paidAt: d.paidAt ?? null,
      settledByReceipt: false,
      acceptsCard: false,
      cardInstallments: false,
      cardPassFees: true,
      cardPassInstallmentFee: true,
      cardPassAnticipation: false,
      sendPending: d.sendPending ?? false,
      createdAt: new Date("2026-12-09T12:00:00Z"),
    }) as Payment;
  return {
    rows,
    reservations,
    async reserve(d: CreatePaymentData, r: ChargeReservation | null) {
      const id = `p${++n}`;
      rows.set(id, toPayment(id, d));
      reservations.set(id, r);
      return rows.get(id)!;
    },
    async create(d: CreatePaymentData) {
      const id = `p${++n}`;
      rows.set(id, toPayment(id, d));
      return rows.get(id)!;
    },
    async confirmSent(id: string, data: Partial<Payment>) {
      const row = { ...rows.get(id)!, ...data, sendPending: false };
      rows.set(id, row);
      return row;
    },
    async releaseReservation(id: string) {
      rows.delete(id);
      reservations.delete(id);
    },
    async listSendPending() {
      return [...rows.values()].filter((p) => p.sendPending);
    },
    async findByExternalId(_provider: string, externalId: string) {
      const row = [...rows.values()].find((p) => p.externalId === externalId);
      return row ? { id: row.id, rentalId: row.rentalId, customerId: row.customerId, status: row.status, purpose: row.purpose } : null;
    },
    async updateDetails(id: string, data: Partial<Payment>) {
      const row = { ...rows.get(id)!, ...data };
      rows.set(id, row);
      return { id, rentalId: row.rentalId, customerId: row.customerId, status: row.status, purpose: row.purpose };
    },
  };
}

function setup(opts: { createCharge: () => Promise<{ externalId: string; status: string }>; listed?: AsaasChargeRef[] }) {
  const payments = fakePayments();
  const listed = opts.listed ?? [];
  const sent: string[] = [];
  const service = new BillingService(
    {
      createCharge: async (input: { externalReference?: string }) => {
        sent.push(input.externalReference ?? "");
        return opts.createCharge();
      },
    } as never,
    { findById: async () => ({ id: "c1", asaasCustomerId: "cus_1" }) } as never,
    payments as never,
    {
      listAllCharges: async (params: { externalReference?: string } = {}) => ({
        items: listed.filter((c) => !params.externalReference || c.externalReference === params.externalReference),
        hasMore: false,
      }),
    } as never,
    { publish: () => undefined } as never,
    { findById: async () => null } as never,
    {
      rentDiscounts: async () => ({ amount: 90, lines: ["Desconto: R$ 10,00"], items: [{ id: "d1", amount: 10, reason: "x" }] }),
      rentFees: async () => ({ amount: 50, lines: ["Condutor adicional — PAI: R$ 50,00"], driverIds: ["drv1"] }),
      now: () => new Date("2026-12-09T13:00:00Z"),
    },
  );
  return { service, payments, sent, listed };
}

const rent = {
  rentalId: "r1",
  customerId: "c1",
  method: "PIX" as const,
  amount: 100,
  dueDate: "2026-12-10",
  purpose: "RENT" as const,
  description: "Aluguel",
  // The surcharge lookup reads the rental; none here = house default.
};

test("reserves locally with the extras, sends our id, then confirms", async () => {
  const t = setup({ createCharge: async () => ({ externalId: "pay_1", status: "PENDING" }) });
  const p = await t.service.createCharge(rent);
  assert.equal(t.sent[0], `r1|pay:${p.id}`);
  assert.equal(p.externalId, "pay_1");
  assert.equal(p.sendPending, false);
  assert.equal(p.amount, 140); // 100 − 10 discount + 50 fee
  assert.equal(p.feesIncluded, 50);
  assert.deepEqual(t.payments.reservations.get(p.id), {
    discounts: [{ id: "d1", amount: 10, reason: "x" }],
    driverFeeIds: ["drv1"],
    creditDate: "2026-12-10",
  });
  assert.equal((p as Payment & { rentDay?: Date }).rentDay?.toISOString().slice(0, 10), "2026-12-10");
});

test("refused by the provider: the reservation goes (discounts/fees return)", async () => {
  const t = setup({
    createCharge: async () => {
      throw new ProviderError("CPF inválido");
    },
  });
  await assert.rejects(t.service.createCharge(rent), /CPF inválido/);
  assert.equal(t.payments.rows.size, 0);
});

test("no answer, and not found: stays reserved; the sync links it later (no second charge)", async () => {
  const t = setup({
    createCharge: async () => {
      throw new ProviderUncertainError("timeout");
    },
  });
  await assert.rejects(t.service.createCharge(rent), /Sincronizar do Asaas/);
  const [reserved] = [...t.payments.rows.values()];
  assert.equal(reserved.sendPending, true);

  // The provider had created it after all: the sync finds it by our reference.
  t.listed.push({
    id: "pay_9",
    status: "PENDING",
    value: 140,
    originalValue: null,
    interestValue: null,
    finePercent: 2,
    interestPercent: 1,
    dueDate: "2026-12-10",
    description: null,
    billingType: "PIX",
    invoiceUrl: "https://i",
    externalReference: `r1|pay:${reserved.id}`,
    paidDate: null,
    netValue: null,
  });
  const result = await t.service.backfillCharges();
  assert.equal(result.recovered, 1);
  assert.equal(result.imported, 0);
  const linked = t.payments.rows.get(reserved.id)!;
  assert.equal(linked.externalId, "pay_9");
  assert.equal(linked.sendPending, false);
  assert.equal(linked.purpose, "RENT");
  assert.equal(t.payments.rows.size, 1);
});

test("no answer but found right away: confirmed on the spot", async () => {
  const t = setup({
    createCharge: async () => {
      throw new ProviderUncertainError("timeout");
    },
  });
  // Whatever id gets reserved, the provider lists a charge with its reference.
  const originalReserve = t.payments.reserve;
  t.payments.reserve = async (d, r) => {
    const p = await originalReserve(d, r);
    t.listed.push({
      id: "pay_7", status: "PENDING", value: 140, originalValue: null, interestValue: null, finePercent: 2,
      interestPercent: 1, dueDate: "2026-12-10", description: null, billingType: "PIX", invoiceUrl: null,
      externalReference: `r1|pay:${p.id}`, paidDate: null, netValue: null,
    });
    return p;
  };
  const p = await t.service.createCharge(rent);
  assert.equal(p.externalId, "pay_7");
  assert.equal(p.sendPending, false);
});

test("a reservation the provider never got is released by the sync after the grace period", async () => {
  const t = setup({
    createCharge: async () => {
      throw new ProviderUncertainError("timeout");
    },
  });
  await assert.rejects(t.service.createCharge(rent));
  const result = await t.service.backfillCharges();
  assert.equal(result.released, 1);
  assert.equal(t.payments.rows.size, 0);
});
