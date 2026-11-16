import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Payment } from "../payments/payment.entity";
import type { PaymentLink } from "./payment-link.entity";
import type { PaymentLinkRepository } from "./payment-link.repository";
import { PaymentLinkService } from "./payment-link.service";

const NOW = new Date("2026-11-16T15:00:00Z");

function fakeRepo() {
  const links: PaymentLink[] = [];
  const repo: PaymentLinkRepository = {
    async create(data) {
      const link = {
        ...data,
        id: `l${links.length + 1}`,
        status: "OPEN",
        paidMethod: null,
        paidAt: null,
        installments: null,
        grossAmount: null,
        cardExternalId: null,
        cardLast4: null,
        cardBrand: null,
        cardPaymentId: null,
        failedCardAttempts: 0,
        renewCount: 0,
        canceledAt: null,
        createdAt: NOW,
        updatedAt: NOW,
      } as PaymentLink;
      links.push(link);
      return link;
    },
    async findById(id) {
      return links.find((l) => l.id === id) ?? null;
    },
    async findByToken(t) {
      return links.find((l) => l.token === t) ?? null;
    },
    async findByPixPaymentId(p) {
      return links.find((l) => l.pixPaymentId === p) ?? null;
    },
    async listByRental(r) {
      return links.filter((l) => l.rentalId === r);
    },
    async update(id, data) {
      const l = links.find((x) => x.id === id)!;
      Object.assign(l, data);
      return l;
    },
    async addFailedCardAttempt(id) {
      const l = links.find((x) => x.id === id)!;
      l.failedCardAttempts += 1;
      return l.failedCardAttempts;
    },
    async claimPaid(id, data) {
      const l = links.find((x) => x.id === id)!;
      if (l.status !== "OPEN") return false;
      Object.assign(l, data, { status: "PAID" });
      return true;
    },
  };
  return { repo, links };
}

const charge = (p: Partial<Payment>): Payment =>
  ({ purpose: "RENT", status: "OVERDUE", amount: 60, label: null, externalId: "pay_x", ...p }) as Payment;

function setup(opts: { cardStatus?: string; cardThrows?: Error } = {}) {
  const { repo, links } = fakeRepo();
  const charges: Payment[] = [
    charge({ id: "c1", dueDate: new Date("2026-10-20T00:00:00Z") }),
    charge({ id: "c2", dueDate: new Date("2026-10-21T00:00:00Z") }),
    charge({ id: "paid", dueDate: new Date("2026-10-19T00:00:00Z"), status: "RECEIVED" }),
  ];
  const created: Record<string, unknown>[] = [];
  const deleted: string[] = [];
  let reconcileFrom: string | null = null;
  const rental = {
    id: "r1",
    code: "LOC-1",
    endDate: new Date("2026-11-07T00:00:00Z"),
    rentReconcileFrom: null,
    customer: { id: "cu1", name: "Daniel Ribeiro das Flores" },
    vehicle: { brand: "Yamaha", model: "Factor 150", plate: "RJL6G99" },
  };
  const billing = {
    async listStoredChargesByRental() {
      return charges.filter((c) => !deleted.includes(c.id));
    },
    async createCharge(cmd: Record<string, unknown>) {
      created.push(cmd);
      const p = charge({ id: `new${created.length}`, status: cmd.channel === "manual" ? "RECEIVED" : "PENDING" });
      charges.push(p);
      return p;
    },
    async deleteCharge(id: string) {
      deleted.push(id);
    },
    async findPaymentById(id: string) {
      return charges.find((c) => c.id === id) ?? null;
    },
    async getCharge(id: string) {
      return { ...charges.find((c) => c.id === id)!, pix: { payload: "000201", encodedImage: "img", expirationDate: "x" } };
    },
    async resolveAsaasCustomerId() {
      return "cus_1";
    },
    async updateCharge() {},
  };
  const gateway = {
    async createCardCharge() {
      if (opts.cardThrows) throw opts.cardThrows;
      return { externalId: "pay_card", installmentId: "ins_1", status: opts.cardStatus ?? "CONFIRMED", last4: "1234", brand: "VISA" };
    },
  };
  const rentals = {
    async getById() {
      return rental;
    },
    async setRentReconcileFrom(_: string, d: string) {
      reconcileFrom = d;
    },
  };
  const statements = {
    async buildModel() {
      return { statement: { balance: 1048.59, from: new Date("2026-10-02T00:00:00Z") } };
    },
  };
  const service = new PaymentLinkService(
    repo,
    rentals as never,
    billing as never,
    gateway as never,
    statements as never,
    null,
    () => NOW,
  );
  return { service, links, created, deleted, charges, reconcile: () => reconcileFrom };
}

const card = {
  installments: 3,
  card: { holderName: "DANIEL R FLORES", number: "4111111111111111", expiryMonth: "12", expiryYear: "2030", ccv: "123" },
  holderInfo: {
    name: "Daniel",
    email: "d@x.com",
    cpfCnpj: "52998224725",
    postalCode: "24130773",
    addressNumber: "177",
    phone: "21991250021",
  },
  remoteIp: "1.2.3.4",
};

describe("PaymentLinkService", () => {
  it("gera: PIX do saldo sem multa, referente ao início, agrupa só as em aberto e congela o início", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: "u1" });
    assert.equal(link.amount, 1048.59);
    assert.equal(t.created[0].method, "PIX");
    assert.equal(t.created[0].finePercent, 0);
    assert.equal(t.created[0].referenceDate, "2026-10-02");
    assert.equal(t.created[0].dueDate, "2026-11-23");
    assert.deepEqual([...t.deleted].sort(), ["c1", "c2"]);
    assert.deepEqual(link.groupedCharges.map((g) => g.paymentId).sort(), ["c1", "c2"]);
    assert.equal(t.reconcile(), "2026-10-02");
  });

  it("não gera dois links abertos para a mesma locação", async () => {
    const t = setup();
    await t.service.create({ rentalId: "r1", userId: null });
    await assert.rejects(() => t.service.create({ rentalId: "r1", userId: null }), /já tem um link/);
  });

  it("cartão aprovado: registra o SALDO (sem juros) referente ao início, remove o PIX e o link fica pago", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null });
    const view = await t.service.payWithCard(link.token, card);
    assert.equal(view.state, "PAID");
    const settlement = t.created.find((c) => c.channel === "manual")!;
    assert.equal(settlement.amount, 1048.59);
    assert.equal(settlement.paidValue, 1048.59);
    assert.equal(settlement.referenceDate, "2026-10-02");
    assert.ok(t.deleted.includes(link.pixPaymentId!));
    assert.equal(t.links[0].installments, 3);
    assert.ok((t.links[0].grossAmount ?? 0) > 1048.59);
  });

  it("cartão recusado: conta a tentativa e não registra pagamento", async () => {
    const t = setup({ cardThrows: Object.assign(new Error("Transação não autorizada."), { code: "PROVIDER_ERROR" }) });
    const link = await t.service.create({ rentalId: "r1", userId: null });
    await assert.rejects(() => t.service.payWithCard(link.token, card), /Pagamento recusado: Transação não autorizada/);
    assert.equal(t.links[0].failedCardAttempts, 1);
    assert.equal(t.links[0].status, "OPEN");
    assert.equal(t.created.filter((c) => c.channel === "manual").length, 0);
  });

  it("depois de 5 recusas o cartão trava naquele link", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null });
    t.links[0].failedCardAttempts = 5;
    await assert.rejects(() => t.service.payWithCard(link.token, card), /Muitas tentativas/);
  });

  it("PIX pago (evento) → link pago; cartão depois é barrado", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null });
    t.charges.find((c) => c.id === link.pixPaymentId)!.status = "RECEIVED";
    await t.service.onPaymentUpdated(link.pixPaymentId!);
    assert.equal(t.links[0].status, "PAID");
    assert.equal(t.links[0].paidMethod, "PIX");
    await assert.rejects(() => t.service.payWithCard(link.token, card), /já foi pago/);
  });

  it("renovar soma 7 dias a partir do vencimento atual", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null });
    const renewed = await t.service.renew(link.id);
    assert.equal(renewed.expiresAt.toISOString(), "2026-11-30T15:00:00.000Z");
    assert.equal(renewed.renewCount, 1);
  });

  it("página pública mostra só o 1º nome", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null });
    const view = await t.service.publicView(link.token);
    assert.equal(view.firstName, "Daniel");
    assert.equal(view.cardOptions.length, 12);
    assert.ok(view.pix);
  });
});
