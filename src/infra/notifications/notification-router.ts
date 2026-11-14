import type { PrismaClient } from "@prisma/client";
import type { NotificationService } from "@/core/notifications/notification.service";
import type { ReconciliationService } from "@/core/reconciliation/reconciliation.service";
import type { DomainEvent } from "@/core/shared/domain-events";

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
};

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
      case "reimbursement.created": {
        const r = await this.db.reimbursementRequest.findUnique({
          where: { id: event.payload.id },
          select: { amount: true, customer: { select: { name: true } } },
        });
        if (!r) return;
        await this.notifications.notify({
          type: "reimbursement.requested",
          title: "Reembolso pedido",
          body: `${r.customer?.name ?? "Um cliente"} pediu ${money(Number(r.amount))}.`,
          url: GESTAO.reimbursements,
          dedupKey: `reimbursement:${event.payload.id}`,
        });
        return;
      }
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
      });
    }
    return delivered;
  }

  /** "Bom dia": what to do today, one notice (the details stay on the dashboard). */
  async sendDailyDigest(today: Date): Promise<number> {
    const day = today.toISOString().slice(0, 10);
    const [charges, idle, newLeads] = await Promise.all([
      this.toCollect(),
      this.db.vehicle.count({ where: { status: "AVAILABLE" } }),
      this.db.lead.count({ where: { status: "NEW", isTest: false } }),
    ]);
    const parts = [
      charges.count > 0
        ? `${charges.count} ${charges.count === 1 ? "cobrança" : "cobranças"} para cobrar (${money(charges.total)})`
        : null,
      idle > 0 ? `${idle} ${idle === 1 ? "veículo parado" : "veículos parados"}` : null,
      newLeads > 0 ? `${newLeads} ${newLeads === 1 ? "lead novo" : "leads novos"}` : null,
    ].filter(Boolean);
    return this.notifications.notify({
      type: "daily.digest",
      title: "Bom dia! Hoje na Pista Livre",
      body: parts.length ? `${parts.join(" · ")}.` : "Nada pendente para hoje. Bom trabalho!",
      url: GESTAO.dashboard,
      dedupKey: `digest:${day}`,
    });
  }
}
