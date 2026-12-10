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
    async claimCardProcessing(id, now, staleBefore) {
      const l = links.find((x) => x.id === id)! as PaymentLink & { cardProcessingAt?: Date | null };
      if (l.status !== "OPEN") return false;
      if (l.cardProcessingAt && l.cardProcessingAt >= staleBefore) return false;
      l.cardProcessingAt = now;
      return true;
    },
    async releaseCardProcessing(id) {
      (links.find((x) => x.id === id)! as PaymentLink & { cardProcessingAt?: Date | null }).cardProcessingAt = null;
    },
  };
  return { repo, links };
}

const charge = (p: Partial<Payment>): Payment =>
  ({
    purpose: "RENT",
    status: "OVERDUE",
    amount: 60,
    label: null,
    externalId: "pay_x",
    acceptsCard: false,
    cardPassFees: true,
    cardPassInstallmentFee: true,
    cardPassAnticipation: true,
    rentalId: "r1",
    customerId: "cu1",
    finePercent: 0,
    interestPercent: 0,
    ...p,
  }) as Payment;

function setup(
  opts: { cardStatus?: string; cardThrows?: Error; failDelete?: string[]; settleFails?: boolean; balance?: number } = {},
) {
  const { repo, links } = fakeRepo();
  const charges: Payment[] = [
    charge({ id: "c1", dueDate: new Date("2026-10-20T00:00:00Z"), externalId: "pay_c1" }),
    charge({ id: "c2", dueDate: new Date("2026-10-21T00:00:00Z"), externalId: "pay_c2" }),
    charge({ id: "paid", dueDate: new Date("2026-10-19T00:00:00Z"), status: "RECEIVED" }),
  ];
  const created: Record<string, unknown>[] = [];
  const deleted: string[] = [];
  const asaasDeleted: string[] = [];
  const settled: { id: string; paidValue: number }[] = [];
  const alerts: { title: string; body: string }[] = [];
  const updatedCharges: { id: string; amount: number }[] = [];
  let pixFails = false;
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
      const p = charge({
        id: `new${created.length}`,
        status: "PENDING",
        externalId: `pay_new${created.length}`,
        amount: cmd.amount as number,
        acceptsCard: Boolean(cmd.acceptsCard),
        cardInstallments: Boolean(cmd.cardInstallments),
        cardPassFees: cmd.cardPassFees !== false,
        cardPassInstallmentFee: cmd.cardPassInstallmentFee !== false,
        cardPassAnticipation: cmd.cardPassAnticipation === true,
      });
      charges.push(p);
      return p;
    },
    async deleteCharge(id: string) {
      if (opts.failDelete?.includes(id)) throw new Error("Asaas fora do ar");
      deleted.push(id);
    },
    async setSurchargeIncluded() {},
    async findPaymentById(id: string) {
      if (deleted.includes(id)) return null;
      return charges.find((c) => c.id === id) ?? null;
    },
    async getCharge(id: string) {
      if (pixFails) throw new Error("Asaas fora do ar");
      return { ...charges.find((c) => c.id === id)!, pix: { payload: "000201", encodedImage: "img", expirationDate: "x" } };
    },
    async resolveAsaasCustomerId() {
      return "cus_1";
    },
    async updateCharge(id: string, input: { amount: number }) {
      updatedCharges.push({ id, amount: input.amount });
    },
    async settleByCard(id: string, input: { paidValue: number }) {
      settled.push({ id, paidValue: input.paidValue });
      const c = charges.find((x) => x.id === id)!;
      c.status = "RECEIVED";
      c.method = "CREDIT_CARD";
      c.paidValue = input.paidValue;
      return { providerSettled: !opts.settleFails };
    },
  };
  const gateway = {
    async createCardCharge() {
      if (opts.cardThrows) throw opts.cardThrows;
      return { externalId: "pay_card", installmentId: "ins_1", status: opts.cardStatus ?? "CONFIRMED", last4: "1234", brand: "VISA" };
    },
    async deleteCharge(externalId: string) {
      asaasDeleted.push(externalId);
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
      return { statement: { balance: opts.balance ?? 1048.59, from: new Date("2026-10-02T00:00:00Z") } };
    },
  };
  const service = new PaymentLinkService(
    repo,
    rentals as never,
    billing as never,
    gateway as never,
    statements as never,
    null,
    async () => "Fulano de Tal",
    () => NOW,
    undefined,
    async (n) => {
      alerts.push(n);
    },
  );
  return {
    service,
    links,
    created,
    deleted,
    asaasDeleted,
    settled,
    charges,
    alerts,
    updatedCharges,
    failPix: () => {
      pixFails = true;
    },
    reconcile: () => reconcileFrom,
  };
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

describe("PaymentLinkService — saldo devedor", () => {
  it("multa e juros das vencidas agrupadas vão no link e ficam marcados como embutidos", async () => {
    const t = setup();
    // c1 venceu em 20/10 com multa de 10% e juros de 1% ao mês.
    Object.assign(t.charges.find((c) => c.id === "c1")!, { finePercent: 10, interestPercent: 1 });
    const preview = await t.service.preview("r1");
    assert.ok(preview.surcharge > 6, `multa+juros ${preview.surcharge}`);
    assert.equal(preview.total, Math.round((preview.balance + preview.surcharge) * 100) / 100);
    await t.service.create({ rentalId: "r1", userId: null });
    assert.equal(t.created[0].amount, preview.total);
    assert.equal(t.created[0].surchargeIncluded, preview.surcharge);
  });

  it("prévia: a lista fecha no saldo (o que não está listado vem no ajuste)", async () => {
    const t = setup();
    const preview = await t.service.preview("r1");
    const listed = preview.charges.reduce((s, c) => s + c.amount, 0);
    assert.equal(Math.round((listed + preview.adjustment) * 100) / 100, preview.balance);
  });

  it("gera: PIX do saldo sem multa, referente ao início, agrupa só as em aberto e congela o início", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: "u1" });
    assert.equal(link.kind, "BALANCE");
    assert.equal(link.amount, 1048.59);
    assert.equal(t.created[0].method, "PIX");
    assert.equal(t.created[0].finePercent, 0);
    assert.equal(t.created[0].acceptsCard, false);
    assert.equal(t.created[0].referenceDate, "2026-10-02");
    assert.equal(t.created[0].dueDate, "2026-11-23");
    assert.deepEqual([...t.deleted].sort(), ["c1", "c2"]);
    assert.deepEqual(link.groupedCharges.map((g) => g.paymentId).sort(), ["c1", "c2"]);
    assert.equal(t.reconcile(), "2026-10-02");
  });

  it("não gera dois links de saldo abertos para a mesma locação", async () => {
    const t = setup();
    await t.service.create({ rentalId: "r1", userId: null });
    await assert.rejects(() => t.service.create({ rentalId: "r1", userId: null }), /já tem um link/);
  });

  it("sem 'aceita cartão' a página só oferece PIX e o cartão é barrado", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null });
    const view = await t.service.publicView(link.token);
    assert.equal(view.cardOptions.length, 0);
    assert.ok(view.pix);
    await assert.rejects(() => t.service.payWithCard(link.token, card), /não aceita cartão/);
  });

  it("sem 'repassar taxas': o cliente paga só o valor, mesmo parcelado", async () => {
    const t = setup();
    const link = await t.service.create({
      rentalId: "r1",
      userId: null,
      acceptsCard: true,
      cardInstallments: true,
      cardPassFees: false,
    });
    const view = await t.service.publicView(link.token);
    assert.ok(view.cardOptions.length > 1);
    assert.ok(view.cardOptions.every((o) => o.total === 1048.59 && o.interest === 0));
    await t.service.payWithCard(link.token, card);
    assert.equal(t.links[0].grossAmount, 1048.59);
  });

  it("repassa a taxa do cartão mas não o a mais do parcelamento: 3× cobra como o à vista", async () => {
    const t = setup();
    const full = await t.service.create({ rentalId: "r1", userId: null, acceptsCard: true, cardInstallments: true });
    const fullView = await t.service.publicView(full.token);
    const t2 = setup();
    const link = await t2.service.create({
      rentalId: "r1",
      userId: null,
      acceptsCard: true,
      cardInstallments: true,
      cardPassInstallmentFee: false,
    });
    const view = await t2.service.publicView(link.token);
    const three = view.cardOptions.find((o) => o.installments === 3)!;
    const fullThree = fullView.cardOptions.find((o) => o.installments === 3)!;
    // Taxas padrão: 1× 0% → sem o a mais do parcelado, só o fixo de R$ 0,49 por parcela.
    assert.equal(three.total, Math.ceil((1048.59 + 0.49 * 3) * 100) / 100);
    assert.ok(three.total < fullThree.total);
  });

  it("cartão sem 'aceitar parcelamento': só à vista; parcelado é barrado", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null, acceptsCard: true });
    const view = await t.service.publicView(link.token);
    assert.deepEqual(view.cardOptions.map((o) => o.installments), [1]);
    await assert.rejects(() => t.service.payWithCard(link.token, card), /só cartão à vista/);
  });

  it("cartão aprovado: a PRÓPRIA cobrança fica paga no cartão pelo saldo (sem juros) e é liquidada, não apagada", async () => {
    const t = setup();
    const link = await t.service.create({
      rentalId: "r1",
      userId: null,
      acceptsCard: true,
      cardInstallments: true,
    });
    const view = await t.service.payWithCard(link.token, card);
    assert.equal(view.state, "PAID");
    assert.deepEqual(t.settled, [{ id: link.pixPaymentId, paidValue: 1048.59 }]);
    assert.deepEqual(t.asaasDeleted, []);
    assert.ok(!t.deleted.includes(link.pixPaymentId!), "o registro local NÃO é apagado");
    assert.equal(t.links[0].installments, 3);
    assert.ok((t.links[0].grossAmount ?? 0) > 1048.59);
  });

  it("cartão recusado: conta a tentativa e não dá baixa", async () => {
    const t = setup({ cardThrows: Object.assign(new Error("Transação não autorizada."), { code: "PROVIDER_ERROR" }) });
    const link = await t.service.create({ rentalId: "r1", userId: null, acceptsCard: true, cardInstallments: true });
    await assert.rejects(() => t.service.payWithCard(link.token, card), /Pagamento recusado: Transação não autorizada/);
    assert.equal(t.links[0].failedCardAttempts, 1);
    assert.equal(t.links[0].status, "OPEN");
    assert.equal(t.settled.length, 0);
  });

  it("cartão sem resposta da operadora: não conta recusa, mantém a trava e avisa a equipe", async () => {
    const t = setup({ cardThrows: Object.assign(new Error("timeout"), { code: "PROVIDER_UNCERTAIN" }) });
    const link = await t.service.create({ rentalId: "r1", userId: null, acceptsCard: true, cardInstallments: true });
    await assert.rejects(() => t.service.payWithCard(link.token, card), /Não tente de novo/);
    assert.equal(t.links[0].failedCardAttempts, 0);
    assert.equal(t.alerts.length, 1);
    // A trava segue: o segundo clique não cobra de novo.
    await assert.rejects(() => t.service.payWithCard(link.token, card), /em andamento/);
  });

  it("duplo clique: a trava no banco barra o segundo enquanto o primeiro cobra", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null, acceptsCard: true, cardInstallments: true });
    const results = await Promise.allSettled([
      t.service.payWithCard(link.token, card),
      t.service.payWithCard(link.token, card),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(t.settled.length, 1);
  });

  it("baixa no Asaas falhou depois do cartão: fica pago aqui e a equipe é avisada", async () => {
    const t = setup({ settleFails: true });
    const link = await t.service.create({ rentalId: "r1", userId: null, acceptsCard: true, cardInstallments: true });
    const view = await t.service.payWithCard(link.token, card);
    assert.equal(view.state, "PAID");
    assert.match(t.alerts[0].title, /segue aberta no Asaas/);
  });

  it("agrupada que não sai do Asaas: o link cobra sem ela e a equipe é avisada", async () => {
    const t = setup({ failDelete: ["c2"] });
    const link = await t.service.create({ rentalId: "r1", userId: null });
    assert.equal(link.amount, Math.round((1048.59 - 60) * 100) / 100);
    assert.deepEqual(t.updatedCharges, [{ id: link.pixPaymentId, amount: link.amount }]);
    assert.deepEqual(link.groupedCharges.map((g) => g.paymentId), ["c1"]);
    assert.match(t.alerts[0].body, /segue em aberto/);
  });

  it("sem sobrar saldo sem as agrupadas que não saíram: nada é gerado", async () => {
    const t = setup({ failDelete: ["c1", "c2"], balance: 120 });
    await assert.rejects(() => t.service.create({ rentalId: "r1", userId: null }), /Nada foi gerado/);
    assert.equal(t.links.length, 0);
    assert.ok(t.alerts.some((a) => /não gerado/.test(a.title)));
  });

  it("página pública: PIX que não carrega vira aviso, não some em silêncio", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null });
    t.failPix();
    const view = await t.service.publicView(link.token);
    assert.equal(view.pix, null);
    assert.match(view.pixError ?? "", /Atualize a página/);
  });

  it("depois de 5 recusas o cartão trava naquele link", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null, acceptsCard: true, cardInstallments: true });
    t.links[0].failedCardAttempts = 5;
    await assert.rejects(() => t.service.payWithCard(link.token, card), /Muitas tentativas/);
  });

  it("PIX pago (evento) → link pago; cartão depois é barrado", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null, acceptsCard: true });
    t.charges.find((c) => c.id === link.pixPaymentId)!.status = "RECEIVED";
    await t.service.onPaymentUpdated(link.pixPaymentId!);
    assert.equal(t.links[0].status, "PAID");
    assert.equal(t.links[0].paidMethod, "PIX");
    await assert.rejects(() => t.service.payWithCard(link.token, card), /já foi feito/);
  });

  it("renovar soma 7 dias a partir do vencimento atual", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null });
    const renewed = await t.service.renew(link.id);
    assert.equal(renewed.expiresAt?.toISOString(), "2026-11-30T15:00:00.000Z");
    assert.equal(renewed.renewCount, 1);
  });

  it("página pública mostra só o 1º nome", async () => {
    const t = setup();
    const link = await t.service.create({ rentalId: "r1", userId: null, acceptsCard: true, cardInstallments: true });
    const view = await t.service.publicView(link.token);
    assert.equal(view.firstName, "Daniel");
    assert.equal(view.cardOptions.length, 12);
  });
});

describe("PaymentLinkService — link de uma cobrança", () => {
  it("cria uma vez, reaproveita, não vence; só cobrança do Asaas em aberto", async () => {
    const t = setup();
    const a = await t.service.linkForCharge("c1", "u1");
    const b = await t.service.linkForCharge("c1", "u1");
    assert.equal(a.id, b.id);
    assert.equal(a.kind, "CHARGE");
    assert.equal(a.expiresAt, null);
    await assert.rejects(() => t.service.linkForCharge("paid", null), /já foi paga/);
    t.charges.push(charge({ id: "manual", externalId: null }));
    await assert.rejects(() => t.service.linkForCharge("manual", null), /fora do Asaas/);
  });

  it("aceitando cartão: paga pelo devido de hoje, a cobrança fica paga no cartão e sai do Asaas", async () => {
    const t = setup();
    t.charges.find((c) => c.id === "c1")!.acceptsCard = true;
    t.charges.find((c) => c.id === "c1")!.cardInstallments = true;
    const link = await t.service.linkForCharge("c1", null);
    const view = await t.service.payWithCard(link.token, card);
    assert.equal(view.state, "PAID");
    assert.deepEqual(t.settled, [{ id: "c1", paidValue: 60 }]);
    assert.deepEqual(t.asaasDeleted, []);
  });

  it("não renova nem cancela link de cobrança", async () => {
    const t = setup();
    const link = await t.service.linkForCharge("c2", null);
    await assert.rejects(() => t.service.renew(link.id), /não vence/);
    await assert.rejects(() => t.service.cancel(link.id), /some com ela/);
  });

  it("cobrança excluída derruba o link (404)", async () => {
    const t = setup();
    const link = await t.service.linkForCharge("c2", null);
    t.deleted.push("c2");
    await assert.rejects(() => t.service.publicView(link.token), (e: { entity?: string }) => e.entity === "PaymentLink");
  });

  it("os links de cobrança não bloqueiam gerar o do saldo", async () => {
    const t = setup();
    await t.service.linkForCharge("c1", null);
    const balance = await t.service.create({ rentalId: "r1", userId: null });
    assert.equal(balance.kind, "BALANCE");
    assert.equal((await t.service.listByRental("r1")).length, 1);
  });
});
