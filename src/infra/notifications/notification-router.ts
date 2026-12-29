import { isDueSoonDay } from "@/core/notifications/group-notices";
import { CONTRACT_END_NOTICE_DAYS, contractEndNoticeKind } from "@/core/rentals/contract-end";
import type { PrismaClient } from "@prisma/client";
import { activeRentalsWithoutSignedContract } from "@/infra/rentals/unsigned-contracts";
import type { NotificationService } from "@/core/notifications/notification.service";
import type { ReconciliationService } from "@/core/reconciliation/reconciliation.service";
import type { DomainEvent } from "@/core/shared/domain-events";
import {
  reimbursementRequestedBody,
  STALE_REIMBURSEMENT_HOURS,
} from "@/core/reimbursements/reimbursement-notice";
import {
  invoiceStatusLabel,
  maintenanceServiceLabel,
  paymentPurposeLabel,
  reimbursementStatusLabel,
  rentalStatusLabel,
  vehicleStatusLabel,
} from "@/lib/labels";

/**
 * After an Inter pix webhook: when to look at the statement again (ms after
 * the webhook), until every pix of the webhook shows up there. The webhook
 * body has no payer name and the line only exists once the "extrato
 * completo" has it, which lags the webhook by seconds to a couple of
 * minutes. Past the last try, the 30-min job still catches it.
 */
export const BANK_CHECK_DELAYS_MS = [10_000, 30_000, 60_000, 120_000, 300_000];

const money = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Screens the notices open (gestão area, with its prefix: the SPA strips it on its own domain). */
const GESTAO = {
  reimbursements: "/gestao/reembolsos",
  finance: "/gestao/financeiro",
  dashboard: "/gestao",
  rental: (id: string) => `/gestao/locacoes/${id}`,
  lead: (id: string) => `/gestao/crm/${id}`,
  signatures: "/gestao/assinaturas",
  vehicle: (id: string) => `/gestao/veiculos/${id}`,
  customer: (id: string) => `/gestao/clientes/${id}`,
};

const calendar = (value: Date | null) =>
  value ? value.toLocaleDateString("pt-BR", { timeZone: "UTC" }) : null;

/** Paid by the gateway or settled here: the charge is paid. */
const PAID = new Set(["RECEIVED", "CONFIRMED"]);
/** Days late that are worth a nudge (each one once per charge). */
export const OVERDUE_MILESTONES = [1, 3, 7, 15];

/** Status changes can go back and forth: the same status again later is news, a burst in the same minute is not. */
const minuteKey = () => new Date().toISOString().slice(0, 16);

/**
 * Domain events → notices. Runs after the event reached the screens and never
 * blocks or breaks the write that published it (errors are logged). Names and
 * values for the text are read here, at the edge, so the events stay small.
 */
export class NotificationRouter {
  constructor(
    private readonly notifications: NotificationService,
    private readonly db: PrismaClient,
    private readonly reconciliation: () => ReconciliationService,
    /** The dashboard's "Para cobrar" numbers (today + overdue, with fine/interest), from the server's own math. */
    private readonly toCollect: () => Promise<{ count: number; total: number }>,
  ) {}

  handle(event: DomainEvent): void {
    this.route(event).catch((error) =>
      console.warn(`[notifications] ${event.type}: ${String((error as Error).message ?? error)}`),
    );
  }

  private async route(event: DomainEvent): Promise<void> {
    switch (event.type) {
      case "reimbursement.submitted":
        // Only once the receipts are all up (the portal's submit, or the job
        // after a few minutes): the notice counts them.
        await this.reimbursementRequested(event.payload.id);
        return;
      case "document.signed": {
        const doc = await this.db.document.findUnique({
          where: { id: event.payload.documentId },
          select: { filename: true, ownerType: true, ownerId: true },
        });
        if (!doc) return;
        const rental =
          doc.ownerType === "RENTAL"
            ? await this.db.rental.findUnique({
                where: { id: doc.ownerId },
                select: { id: true, code: true, customer: { select: { name: true } } },
              })
            : null;
        await this.notifications.notify({
          type: "contract.signed",
          title: "Documento assinado",
          body: rental
            ? `${rental.customer?.name ?? "O cliente"} assinou ${doc.filename} (${rental.code}).`
            : `Todos assinaram ${doc.filename}.`,
          url: rental ? GESTAO.rental(rental.id) : GESTAO.signatures,
          dedupKey: `signed:${event.payload.documentId}`,
        });
        return;
      }
      case "lead.created": {
        if (event.payload.isTest) return;
        await this.notifications.notify({
          type: "lead.created",
          title: "Lead novo",
          body: `${event.payload.name} chegou pelo site ou por um link de campanha.`,
          url: GESTAO.lead(event.payload.id),
          dedupKey: `lead:${event.payload.id}`,
        });
        return;
      }
      case "lead.documents_submitted": {
        if (event.payload.isTest) return;
        await this.notifications.notify({
          type: "lead.documents",
          title: "Cadastro enviado",
          body: `${event.payload.name} mandou os dados e os documentos.`,
          url: GESTAO.lead(event.payload.id),
          dedupKey: `lead-docs:${event.payload.id}`,
        });
        return;
      }
      case "bank.updated":
        await this.checkReconciliation();
        return;
      case "payment.created":
        await this.payment("payment.created", event.payload.paymentId, null);
        return;
      case "payment.updated":
        await this.payment("payment.updated", event.payload.paymentId, event.payload.status);
        return;
      case "invoice.updated": {
        if (!["AUTHORIZED", "CANCELED", "ERROR", "CANCELLATION_DENIED"].includes(event.payload.status)) return;
        const who = event.payload.customerId ? await this.customerName(event.payload.customerId) : null;
        await this.notifications.notify({
          type: "invoice.updated",
          title: `Nota fiscal ${invoiceStatusLabel(event.payload.status).toLowerCase()}`,
          body: who ? `Nota fiscal de ${who}.` : null,
          url: event.payload.rentalId
            ? GESTAO.rental(event.payload.rentalId)
            : event.payload.customerId
              ? GESTAO.customer(event.payload.customerId)
              : GESTAO.finance,
          dedupKey: `nf:${event.payload.invoiceId}:${event.payload.status}`,
        });
        return;
      }
      case "rental.created": {
        const rental = await this.rental(event.payload.id);
        await this.notifications.notify({
          type: "rental.created",
          title: "Locação nova",
          body: rental ? `${event.payload.code}: ${rental.customer} com ${rental.vehicle}.` : event.payload.code,
          url: GESTAO.rental(event.payload.id),
          dedupKey: `rental:${event.payload.id}`,
        });
        return;
      }
      case "rental.status_changed": {
        if (event.payload.status === "DRAFT") return;
        const rental = await this.rental(event.payload.id);
        await this.notifications.notify({
          type: "rental.status",
          title: `Locação ${rentalStatusLabel(event.payload.status).toLowerCase()}`,
          body: rental ? `${event.payload.code}: ${rental.customer} com ${rental.vehicle}.` : event.payload.code,
          url: GESTAO.rental(event.payload.id),
          dedupKey: `rental-status:${event.payload.id}:${event.payload.status}:${minuteKey()}`,
        });
        return;
      }
      case "vehicle.status_changed": {
        const vehicle = await this.db.vehicle.findUnique({
          where: { id: event.payload.id },
          select: { model: { select: { name: true, brand: { select: { name: true } } } } },
        });
        await this.notifications.notify({
          type: "vehicle.status",
          title: `Veículo: ${vehicleStatusLabel(event.payload.status)}`,
          body: vehicle?.model
            ? `${event.payload.plate} · ${vehicle.model.brand.name} ${vehicle.model.name}`
            : event.payload.plate,
          url: GESTAO.vehicle(event.payload.id),
          dedupKey: `vehicle-status:${event.payload.id}:${event.payload.status}:${minuteKey()}`,
        });
        return;
      }
      case "customer.created":
        await this.notifications.notify({
          type: "customer.created",
          title: "Cliente novo",
          body: `${event.payload.name} foi cadastrado.`,
          url: GESTAO.customer(event.payload.id),
          dedupKey: `customer:${event.payload.id}`,
        });
        return;
      case "signature.updated":
        await this.signature(event.payload.requestId, event.payload.documentId, event.payload.status);
        return;
      case "maintenance_request.submitted":
        // Only after the photos are stored (a request whose photo failed is undone).
        await this.maintenanceRequested(event.payload.id);
        return;
      case "reimbursement.updated": {
        if (event.payload.status === "PENDING") return;
        const who = await this.customerName(event.payload.customerId);
        await this.notifications.notify({
          type: "reimbursement.updated",
          title: `Reembolso ${reimbursementStatusLabel(event.payload.status).toLowerCase()}`,
          body: who ? `Pedido de ${who}.` : null,
          url: GESTAO.reimbursements,
          dedupKey: `reimbursement:${event.payload.id}:${event.payload.status}`,
        });
        return;
      }
      default:
        return;
    }
  }

  /**
   * New "Pix para conciliar" suggestions, once per pix (the dedup key is the
   * bank line). Called on the Inter webhook and by the periodic job, so it
   * works even without the webhook. A bank that is down is silently skipped.
   */
  async checkReconciliation(): Promise<number> {
    const view = await this.reconciliation().suggestions();
    if (view.error) return 0;
    let delivered = 0;
    for (const s of view.suggestions) {
      delivered += await this.notifications.notify({
        type: "reconciliation.suggestion",
        title: "Pix para conciliar",
        body: `${s.customer.name}: pix de ${money(s.credit.amount)} — confira e dê baixa.`,
        url: GESTAO.finance,
        dedupKey: `recon:${s.credit.key}`,
        // Told before Dec/2026 under the line's old composite key: not again.
        dedupAliases: s.credit.legacyKey ? [`recon:${s.credit.legacyKey}`] : [],
      });
    }
    return delivered;
  }

  /**
   * "Transação recebida" / "Transação enviada": each line of today's Inter
   * statement, once. Returns the endToEndIds seen (the webhook waits for its
   * own pix to show up).
   */
  async checkBankCredits(): Promise<{ delivered: number; seen: Set<string> }> {
    const lines = await this.reconciliation().todayMovements();
    const prefix = (c: (typeof lines)[number]) => (c.direction === "in" ? "credit" : "debit");
    const keyOf = (c: (typeof lines)[number]) => `${prefix(c)}:${c.key}`;
    // First round in a group: today's lines count as told (no flood of the whole day).
    await this.notifications.primeGroupOnce("bank", lines.map(keyOf));
    let delivered = 0;
    for (const c of lines) {
      const incoming = c.direction === "in";
      const who = c.counterparty ?? (incoming ? "Remetente não identificado" : "Destinatário não identificado");
      delivered += await this.notifications.notify({
        type: incoming ? "bank.credit" : "bank.debit",
        title: incoming ? "Transação recebida" : "Transação enviada",
        body: `${who}: ${c.pix ? "pix de " : ""}${money(c.amount)}${c.pix ? "" : incoming ? " recebidos" : " enviados"}.`,
        url: GESTAO.finance,
        dedupKey: keyOf(c),
        // The same line told under its old composite key (before Dec/2026).
        dedupAliases: c.legacyKey ? [`${prefix(c)}:${c.legacyKey}`] : [],
      });
    }
    return { delivered, seen: new Set(lines.flatMap((c) => (c.endToEndId ? [c.endToEndId] : []))) };
  }

  /**
   * The Inter told us a pix landed: look at the statement until that pix is
   * there, then tell. The webhook body has no payer name, and the line (with
   * its stable key) only exists once the "extrato completo" has it — it lags
   * the webhook by seconds to minutes. So instead of guessing two fixed
   * moments, each round checks whether the webhook's endToEndIds already show
   * up and stops as soon as they all do (`BANK_CHECK_DELAYS_MS`). Without
   * endToEndIds (an unexpected body) it does two rounds, as before.
   * Debounced: webhooks in a burst join the round already scheduled.
   */
  scheduleBankCheck(endToEndIds: string[] = []): void {
    const g = globalThis as unknown as { __bankCheck?: BankCheckState };
    const state = (g.__bankCheck ??= { pending: new Set(), attempt: 0, timer: null, blind: 0 });
    for (const id of endToEndIds) state.pending.add(id);
    if (endToEndIds.length === 0) state.blind = Math.max(state.blind, 2);
    if (state.timer) return;
    state.attempt = 0;

    const round = async () => {
      state.timer = null;
      let seen = new Set<string>();
      try {
        seen = (await this.checkBankCredits()).seen;
      } catch (e) {
        console.warn("[notifications] transação recebida:", String(e));
      }
      await this.checkReconciliation().catch((e: unknown) => console.warn("[notifications] pix para conciliar:", String(e)));
      for (const id of seen) state.pending.delete(id);
      state.blind = Math.max(0, state.blind - 1);
      state.attempt += 1;
      const next = BANK_CHECK_DELAYS_MS[state.attempt];
      if ((state.pending.size > 0 || state.blind > 0) && next !== undefined) {
        state.timer = setTimeout(() => void round(), next - BANK_CHECK_DELAYS_MS[state.attempt - 1]);
        return;
      }
      if (state.pending.size > 0) {
        console.warn(`[notifications] ${state.pending.size} pix do webhook ainda fora do extrato; o job de 30 min confere.`);
      }
      state.pending.clear();
      state.blind = 0;
    };
    state.timer = setTimeout(() => void round(), BANK_CHECK_DELAYS_MS[0]);
  }

  /** "Reembolso pedido": who, which rental/vehicle, how much, why, how many files, linked or not. */
  async reimbursementRequested(id: string): Promise<void> {
    const r = await this.db.reimbursementRequest.findUnique({
      where: { id },
      select: {
        id: true,
        amount: true,
        reason: true,
        status: true,
        customer: { select: { name: true } },
        rental: { select: { code: true, vehicle: { select: { plate: true } } } },
        maintenance: { select: { performedAt: true, services: true } },
      },
    });
    if (!r || r.status !== "PENDING") return;
    const files = await this.db.document.count({ where: { ownerType: "REIMBURSEMENT", ownerId: r.id } });
    await this.notifications.notify({
      type: "reimbursement.requested",
      title: "Reembolso pedido",
      body: reimbursementRequestedBody({
        customerName: r.customer?.name ?? null,
        rentalCode: r.rental?.code ?? null,
        plate: r.rental?.vehicle?.plate ?? null,
        amount: Number(r.amount),
        reason: r.reason,
        files,
        maintenance: r.maintenance
          ? { performedAt: r.maintenance.performedAt, services: r.maintenance.services.map(maintenanceServiceLabel) }
          : null,
      }),
      url: `${GESTAO.reimbursements}?pedido=${r.id}`,
      dedupKey: `reimbursement:${r.id}`,
    });
  }

  /** "Pedido de manutenção": who asked, what, which vehicle/rental and the km. */
  async maintenanceRequested(id: string): Promise<void> {
    const r = await this.db.maintenanceRequest.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        origin: true,
        description: true,
        mileage: true,
        vehicleId: true,
        requestedByUserId: true,
        vehicle: { select: { plate: true } },
        rental: { select: { code: true } },
        customer: { select: { name: true } },
      },
    });
    if (!r || r.status !== "OPEN") return;
    const who =
      r.origin === "CUSTOMER"
        ? (r.customer?.name ?? "O cliente")
        : r.requestedByUserId
          ? ((await this.db.user.findUnique({ where: { id: r.requestedByUserId }, select: { name: true } }))?.name ?? "A equipe")
          : "A equipe";
    const where = [r.vehicle.plate, r.rental?.code, r.origin !== "CUSTOMER" ? r.customer?.name : null].filter(Boolean).join(" · ");
    const text = r.description.length > 140 ? `${r.description.slice(0, 139)}…` : r.description;
    await this.notifications.notify({
      type: "maintenance.requested",
      title: r.origin === "CUSTOMER" ? "Cliente pediu manutenção" : "Pedido de manutenção",
      body: `${who}: "${text}" — ${where}${r.mileage != null ? ` · ${r.mileage.toLocaleString("pt-BR")} km` : ""}`,
      url: `${GESTAO.vehicle(r.vehicleId)}?pedido=${r.id}`,
      dedupKey: `maintenance-request:${r.id}`,
      exceptUserIds: r.requestedByUserId ? [r.requestedByUserId] : [],
    });
  }

  /** "Bom dia": what to do today, one notice (the details stay on the dashboard). */
  async sendDailyDigest(today: Date, now = new Date()): Promise<number> {
    const day = today.toISOString().slice(0, 10);
    const staleBefore = new Date(now.getTime() - STALE_REIMBURSEMENT_HOURS * 3_600_000);
    const [charges, idle, newLeads, unsigned, staleRefunds, openMaintenanceRequests] = await Promise.all([
      this.toCollect(),
      this.db.vehicle.count({ where: { status: "AVAILABLE" } }),
      this.db.lead.count({ where: { status: "NEW", isTest: false } }),
      activeRentalsWithoutSignedContract(this.db),
      this.db.reimbursementRequest.count({ where: { status: "PENDING", createdAt: { lt: staleBefore } } }),
      this.db.maintenanceRequest.count({ where: { status: "OPEN" } }),
    ]);
    const parts = [
      charges.count > 0
        ? `${charges.count} ${charges.count === 1 ? "cobrança" : "cobranças"} para cobrar (${money(charges.total)})`
        : null,
      idle > 0 ? `${idle} ${idle === 1 ? "veículo parado" : "veículos parados"}` : null,
      newLeads > 0 ? `${newLeads} ${newLeads === 1 ? "lead novo" : "leads novos"}` : null,
      unsigned.length > 0
        ? `${unsigned.length} ${unsigned.length === 1 ? "locação ativa sem contrato assinado" : "locações ativas sem contrato assinado"} (${unsigned.map((r) => r.code).join(", ")})`
        : null,
      staleRefunds > 0
        ? `${staleRefunds} ${staleRefunds === 1 ? "reembolso esperando análise" : "reembolsos esperando análise"} há mais de ${STALE_REIMBURSEMENT_HOURS} h`
        : null,
      openMaintenanceRequests > 0
        ? `${openMaintenanceRequests} ${openMaintenanceRequests === 1 ? "pedido de manutenção em aberto" : "pedidos de manutenção em aberto"}`
        : null,
    ].filter(Boolean);
    return this.notifications.notify({
      type: "daily.digest",
      title: "Bom dia! Hoje na Pista Livre",
      body: parts.length ? `${parts.join(" · ")}.` : "Nada pendente para hoje. Bom trabalho!",
      url: GESTAO.dashboard,
      dedupKey: `digest:${day}`,
    });
  }

  /** "Cobrança emitida" / "Pagamento recebido" (each once per charge). */
  private async payment(kind: "payment.created" | "payment.updated", paymentId: string, status: string | null) {
    if (kind === "payment.updated" && (!status || !PAID.has(status))) return;
    const p = await this.db.payment.findUnique({
      where: { id: paymentId },
      select: {
        amount: true,
        paidValue: true,
        purpose: true,
        dueDate: true,
        provider: true,
        customerId: true,
        rental: { select: { id: true, code: true } },
      },
    });
    if (!p) return;
    const who = await this.customerName(p.customerId);
    const what = [paymentPurposeLabel(p.purpose), p.rental?.code].filter(Boolean).join(" · ");
    const url = p.rental ? GESTAO.rental(p.rental.id) : p.customerId ? GESTAO.customer(p.customerId) : GESTAO.finance;
    if (kind === "payment.created") {
      await this.notifications.notify({
        type: "payment.created",
        title: "Cobrança emitida",
        body: `${who ?? "Cliente"}: ${money(Number(p.amount))} (${what})${p.dueDate ? `, vence ${calendar(p.dueDate)}` : ""}.`,
        url,
        dedupKey: `charge:${paymentId}`,
      });
      return;
    }
    const value = Number(p.paidValue ?? p.amount);
    await this.notifications.notify({
      type: "payment.received",
      title: "Pagamento recebido",
      body: `${who ?? "Cliente"} pagou ${money(value)} (${what})${p.provider === "manual" ? ", baixa no sistema" : ""}.`,
      url,
      dedupKey: `paid:${paymentId}`,
    });
  }

  /** Sent to the provider, canceled or refused, or signed by everyone (same notice as document.signed). */
  private async signature(requestId: string, documentId: string, status: string) {
    if (!["SENT", "SIGNED", "CANCELED", "REFUSED"].includes(status)) return;
    const [request, doc] = await Promise.all([
      this.db.signatureRequest.findUnique({ where: { id: requestId }, select: { name: true } }),
      this.db.document.findUnique({
        where: { id: documentId },
        select: { filename: true, ownerType: true, ownerId: true },
      }),
    ]);
    const rental =
      doc?.ownerType === "RENTAL"
        ? await this.db.rental.findUnique({ where: { id: doc.ownerId }, select: { id: true, code: true } })
        : null;
    const label = request?.name ?? doc?.filename ?? "Documento";
    const where = rental ? ` (${rental.code})` : "";
    const url = rental ? GESTAO.rental(rental.id) : GESTAO.signatures;
    if (status === "SIGNED") {
      await this.notifications.notify({
        type: "contract.signed",
        title: "Documento assinado",
        body: `Todos assinaram ${label}${where}.`,
        url,
        dedupKey: `signed:${documentId}`,
      });
      return;
    }
    await this.notifications.notify({
      type: status === "SENT" ? "signature.sent" : "signature.canceled",
      title:
        status === "SENT"
          ? "Enviado para assinatura"
          : status === "REFUSED"
            ? "Assinatura recusada"
            : "Assinatura cancelada",
      body: `${label}${where}.`,
      url,
      dedupKey: `sig:${requestId}:${status}`,
    });
  }

  /**
   * Charges that reached 1, 3, 7 or 15 days late (once per charge and mark).
   * Only on the day it crosses the mark (or the next, if the server was down),
   * so the first run does not flood the team with every old debt.
   */
  async checkOverdue(
    charges: {
      id: string;
      dueDate: Date | null;
      amount: number;
      customer: string | null;
      rentalId: string | null;
      rentalCode: string | null;
    }[],
    today: Date,
  ): Promise<number> {
    let delivered = 0;
    for (const c of charges) {
      if (!c.dueDate) continue;
      const days = Math.round((today.getTime() - c.dueDate.getTime()) / 86_400_000);
      const mark = [...OVERDUE_MILESTONES].reverse().find((m) => days >= m && days - m <= 1);
      if (!mark) continue;
      delivered += await this.notifications.notify({
        type: "payment.overdue",
        title: `Cobrança com ${mark} ${mark === 1 ? "dia" : "dias"} de atraso`,
        body: `${c.customer ?? "Cliente"}: ${money(c.amount)}${c.rentalCode ? ` (${c.rentalCode})` : ""}, venceu ${calendar(c.dueDate)}.`,
        url: c.rentalId ? GESTAO.rental(c.rentalId) : GESTAO.finance,
        dedupKey: `late:${c.id}:${mark}`,
      });
    }
    return delivered;
  }

  /**
   * Rent charges due in N days (monthly) or Y days (weekly), from the group
   * settings: one notice per charge. Daily rent has none (it is due every day).
   */
  async checkDueSoon(
    today: Date,
    days: { monthly: number; weekly: number; monthlyEvery: number | null; weeklyEvery: number | null },
  ): Promise<number> {
    const at = (n: number) => new Date(today.getTime() + n * 86_400_000);
    const rows = await this.db.payment.findMany({
      where: {
        purpose: "RENT",
        status: "PENDING",
        dueDate: { gte: at(1), lte: at(Math.max(days.monthly, days.weekly)) },
        rental: { status: "ACTIVE" },
      },
      select: {
        id: true,
        amount: true,
        dueDate: true,
        rentalId: true,
        rental: { select: { code: true, ratePeriod: true, customer: { select: { name: true } } } },
      },
    });
    let delivered = 0;
    for (const p of rows) {
      const period = p.rental?.ratePeriod;
      const rule =
        period === "MONTHLY"
          ? { start: days.monthly, every: days.monthlyEvery }
          : period === "WEEKLY"
            ? { start: days.weekly, every: days.weeklyEvery }
            : null;
      if (!rule || !p.dueDate) continue;
      const lead = Math.round((p.dueDate.getTime() - today.getTime()) / 86_400_000);
      if (!isDueSoonDay(lead, rule.start, rule.every)) continue;
      delivered += await this.notifications.notify({
        type: "payment.due_soon",
        title: `Aluguel vence em ${lead} ${lead === 1 ? "dia" : "dias"}`,
        body: `${p.rental?.customer?.name ?? "Cliente"}: ${money(Number(p.amount))}${p.rental?.code ? ` (${p.rental.code})` : ""}, vence ${calendar(p.dueDate)}.`,
        url: p.rentalId ? GESTAO.rental(p.rentalId) : GESTAO.finance,
        dedupKey: `due:${p.id}:${lead}`,
      });
    }
    return delivered;
  }

  /**
   * Contrato acabando: 7 dias antes do fim e no dia seguinte a ele (prazo
   * vencido) — encerrar ou estender é da equipe; a cobrança para sozinha no fim.
   */
  async checkContractEnds(today: Date): Promise<number> {
    const day = (n: number) => new Date(today.getTime() + n * 86_400_000);
    const rows = await this.db.rental.findMany({
      where: {
        status: "ACTIVE",
        endDate: { gte: day(-1), lte: day(CONTRACT_END_NOTICE_DAYS) },
        customer: { isTest: false },
      },
      select: {
        id: true,
        code: true,
        status: true,
        endDate: true,
        customer: { select: { name: true } },
        vehicle: { select: { plate: true } },
      },
    });
    let delivered = 0;
    for (const r of rows) {
      const kind = contractEndNoticeKind(r, today);
      if (!kind || !r.endDate) continue;
      const who = `${r.customer?.name ?? "Cliente"} · ${r.vehicle?.plate ?? "veículo"} (${r.code})`;
      delivered += await this.notifications.notify({
        type: "rental.ending",
        title: kind === "ending" ? `Contrato acaba em ${CONTRACT_END_NOTICE_DAYS} dias` : "Contrato acabou: cobrança parada",
        body:
          kind === "ending"
            ? `${who}: termina em ${calendar(r.endDate)}. Encerre a locação ou estenda a data de fim; a cobrança automática para no fim.`
            : `${who}: terminou em ${calendar(r.endDate)} e segue ativa. Encerre a locação ou estenda a data de fim para voltar a cobrar.`,
        url: GESTAO.rental(r.id),
        dedupKey: `contract-end:${r.id}:${r.endDate.toISOString().slice(0, 10)}:${kind}`,
      });
    }
    return delivered;
  }

  private async customerName(id: string | null): Promise<string | null> {
    if (!id) return null;
    const c = await this.db.customer.findUnique({ where: { id }, select: { name: true } });
    return c?.name ?? null;
  }

  private async rental(id: string): Promise<{ customer: string; vehicle: string } | null> {
    const r = await this.db.rental.findUnique({
      where: { id },
      select: { customer: { select: { name: true } }, vehicle: { select: { plate: true } } },
    });
    return r ? { customer: r.customer?.name ?? "cliente", vehicle: r.vehicle?.plate ?? "veículo" } : null;
  }
}

/** The pending check after Inter pix webhooks (globalThis: one per process, across module graphs). */
interface BankCheckState {
  /** endToEndIds of webhook pix not yet seen in the statement. */
  pending: Set<string>;
  attempt: number;
  timer: ReturnType<typeof setTimeout> | null;
  /** Rounds still owed to a webhook without endToEndIds. */
  blind: number;
}
