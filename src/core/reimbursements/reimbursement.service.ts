import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import type { EventBus } from "../ports/event-bus.port";
import type {
  TransferGateway,
  TransferStatusReader,
} from "../ports/transfer-gateway.port";
import type { TransferWebhookEvent } from "../ports/payment-gateway.port";
import {
  isPayable,
  isRejectable,
  isReviewable,
  mapTransferStatus,
  PIX_KEY_TYPES,
  type PixKeyType,
  type ReimbursementRequest,
  type ReimbursementStatus,
} from "./reimbursement.entity";
import type { ReimbursementRepository } from "./reimbursement.repository";

export interface RequestReimbursementCommand {
  customerId: string;
  rentalId: string | null;
  maintenanceId?: string | null;
  walletMethodId?: string | null;
  pixOwnerName?: string | null;
  amount: number;
  /** Km do painel (o portal exige; null = sem a regra, ex.: testes). */
  mileage?: number | null;
  reason: string;
  pixKey: string;
  pixKeyType: PixKeyType;
}

/** What an approval is tied to: the maintenance paid for, or why it isn't one. */
export type ReimbursementLink =
  | { maintenanceId: string }
  | { notMaintenanceReason: string };

/** Throws unless the request can still be approved (PENDING). */
/** A refund paid outside the system: when, how much, a note. */
export interface PaidCommand {
  /** Calendar date (midnight UTC). */
  paidAt: Date;
  paidAmount: number;
  note?: string | null;
}

/** The payment data, checked (field errors for the screen). */
export function checkPaid(command: PaidCommand): { paidAt: Date; paidAmount: number; paidNote: string | null } {
  const paidAmount = Number(command.paidAmount);
  if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
    throw new ValidationError("Dados inválidos", { paidAmount: "Informe o valor pago" });
  }
  if (!(command.paidAt instanceof Date) || Number.isNaN(command.paidAt.getTime())) {
    throw new ValidationError("Dados inválidos", { paidAt: "Informe a data do pagamento" });
  }
  return { paidAt: command.paidAt, paidAmount, paidNote: command.note?.trim() || null };
}

export function assertApprovable(request: ReimbursementRequest): void {
  if (!isReviewable(request.status)) {
    throw new ValidationError(
      request.status === "APPROVED"
        ? "Este reembolso já foi aprovado"
        : "Solicitação já foi analisada",
    );
  }
}

/**
 * Reimbursement use-cases. A customer requests a refund in the portal; staff
 * approves (tying it to a maintenance, or saying why it isn't one) or rejects,
 * pays by hand outside the system and records it as paid. Nothing here moves
 * money. Legacy provider transfers (transferId) still settle by webhook/read-back.
 */
export class ReimbursementService {
  constructor(
    private readonly repo: ReimbursementRepository,
    private readonly gateway: TransferGateway,
    private readonly events: EventBus,
    /** Optional read-back reader (Inter) used to settle by authoritative status. */
    private readonly statusReader?: TransferStatusReader,
  ) {}

  /** Customer creates a PENDING request. Validated here (domain owns the rules). */
  /** Undo a just-created request whose required photo couldn't be stored. */
  async deleteRequest(id: string): Promise<void> {
    await this.repo.delete(id);
  }

  async request(
    command: RequestReimbursementCommand,
  ): Promise<ReimbursementRequest> {
    const amount = Number(command.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new ValidationError("Informe um valor de reembolso válido");
    }
    const reason = command.reason.trim();
    if (reason.length < 3) {
      throw new ValidationError("Descreva o motivo do reembolso");
    }
    const pixKey = command.pixKey.trim();
    if (!pixKey) throw new ValidationError("Informe a chave pix de destino");
    if (!PIX_KEY_TYPES.includes(command.pixKeyType)) {
      throw new ValidationError("Tipo de chave pix inválido");
    }

    // One live request per maintenance (a rejected one may be re-requested).
    const maintenanceId = command.maintenanceId ?? null;
    if (maintenanceId) {
      const existing = await this.repo.findActiveByMaintenanceId(maintenanceId);
      if (existing) {
        throw new ValidationError(
          "Já existe um pedido de reembolso para esta manutenção",
        );
      }
    }

    const created = await this.repo.create({
      customerId: command.customerId,
      rentalId: command.rentalId,
      maintenanceId,
      walletMethodId: command.walletMethodId ?? null,
      pixOwnerName: command.pixOwnerName ?? null,
      amount,
      mileage: command.mileage ?? null,
      reason,
      pixKey,
      pixKeyType: command.pixKeyType,
    });

    this.events.publish({
      type: "reimbursement.created",
      payload: {
        id: created.id,
        customerId: created.customerId,
        rentalId: created.rentalId,
      },
    });
    return created;
  }

  /**
   * "Envio concluído": the request and its receipts are all stored. Publishes
   * `reimbursement.submitted` once (the team's notice); repeated calls are no-ops.
   */
  async submit(id: string): Promise<boolean> {
    const r = await this.repo.findById(id);
    if (!r) throw new NotFoundError("Reimbursement", id);
    if (!(await this.repo.claimSubmitted(id))) return false;
    this.events.publish({
      type: "reimbursement.submitted",
      payload: { id: r.id, customerId: r.customerId, rentalId: r.rentalId },
    });
    return true;
  }

  /** The job: requests nobody marked as sent after `cutoff` are sent now. */
  async submitStale(cutoff: Date): Promise<number> {
    let n = 0;
    for (const id of await this.repo.unsubmittedBefore(cutoff)) {
      if (await this.submit(id).catch(() => false)) n++;
    }
    return n;
  }

  getById(id: string): Promise<ReimbursementRequest | null> {
    return this.repo.findById(id);
  }

  listByCustomer(customerId: string): Promise<ReimbursementRequest[]> {
    return this.repo.listByCustomer(customerId);
  }

  listByRental(rentalId: string): Promise<ReimbursementRequest[]> {
    return this.repo.listByRental(rentalId);
  }

  listAll(status?: ReimbursementStatus): Promise<ReimbursementRequest[]> {
    return this.repo.listAll(status);
  }

  countPending(): Promise<number> {
    return this.repo.countPending();
  }

  byIds(ids: string[]): Promise<ReimbursementRequest[]> {
    return this.repo.byIds(ids);
  }

  /**
   * Approve a request. No money moves (the pix is sent by hand in Asaas/the
   * bank, then "Marcar como pago"). The link is REQUIRED — the customer always
   * says why they ask, so the staff can tell: the maintenance it paid for, or
   * why it isn't one. Only PENDING requests.
   *
   * `paid` ("Já paguei por fora"): approved AND recorded as paid in the same
   * write — never an approval left without its payment because a second call
   * failed. The payment data is checked before anything is written.
   */
  async approve(
    id: string,
    userId: string,
    link: ReimbursementLink,
    paid: PaidCommand | null = null,
  ): Promise<ReimbursementRequest> {
    const payment = paid ? checkPaid(paid) : null;
    const request = await this.mustFind(id);
    assertApprovable(request);
    const maintenanceId = "maintenanceId" in link ? link.maintenanceId.trim() : null;
    const notMaintenanceReason =
      "notMaintenanceReason" in link ? link.notMaintenanceReason.trim() : null;
    if (maintenanceId) {
      const other = await this.repo.findActiveByMaintenanceId(maintenanceId);
      if (other && other.id !== id) {
        throw new ValidationError(
          "Essa manutenção já está ligada a outro pedido de reembolso",
        );
      }
    } else if (!notMaintenanceReason || notMaintenanceReason.length < 3) {
      throw new ValidationError("Dados inválidos", {
        reason: "Diga por que não é manutenção",
      });
    }

    const now = new Date();
    const updated = await this.repo.update(id, {
      status: payment ? "PAID" : "APPROVED",
      maintenanceId,
      notMaintenanceReason: maintenanceId ? null : notMaintenanceReason,
      approvedAt: now,
      approvedByUserId: userId,
      reviewedByUserId: userId,
      reviewedAt: now,
      ...(payment ?? {}),
    });
    this.publishUpdated(updated);
    return updated;
  }

  /** Reject a request with a note: under analysis, or approved and not paid yet. */
  async reject(
    id: string,
    userId: string,
    note: string,
  ): Promise<ReimbursementRequest> {
    const request = await this.mustFind(id);
    if (!isRejectable(request)) {
      throw new ValidationError("Solicitação já foi analisada");
    }
    const staffNote = note.trim();
    if (staffNote.length < 3) {
      throw new ValidationError("Informe o motivo da recusa");
    }

    const updated = await this.repo.update(id, {
      status: "REJECTED",
      staffNote,
      reviewedByUserId: userId,
      reviewedAt: new Date(),
    });

    this.publishUpdated(updated);
    return updated;
  }

  /**
   * Record a request as paid OUTSIDE the system (pix sent in Asaas/the bank by
   * hand — money never leaves through here). Approved first (the link to the
   * maintenance is decided there), or a failed legacy transfer. `paidAt` is a calendar date
   * (midnight UTC); the amount may differ from what was asked (partial/rounded).
   */
  async markPaid(
    id: string,
    userId: string,
    command: { paidAt: Date; paidAmount: number; note?: string | null },
  ): Promise<ReimbursementRequest> {
    const request = await this.mustFind(id);
    if (!isPayable(request)) {
      throw new ConflictError(
        request.status === "PAID"
          ? "Este reembolso já está pago"
          : request.status === "PENDING"
            ? "Aprove o reembolso antes (com a manutenção vinculada) e depois marque como pago"
            : "Este reembolso não pode mais ser marcado como pago",
      );
    }
    const payment = checkPaid(command);

    const updated = await this.repo.update(id, {
      status: "PAID",
      ...payment,
      reviewedByUserId: userId,
      reviewedAt: new Date(),
    });
    this.publishUpdated(updated);
    return updated;
  }

  /**
   * Settle a request from a transfer webhook (TRANSFER_DONE/FAILED/…). Unknown
   * transfers (not tied to a request) are ignored — the provider may notify about
   * transfers we didn't originate.
   */
  async syncFromTransferWebhook(event: TransferWebhookEvent): Promise<void> {
    const request = await this.repo.findByTransferId(event.externalTransferId);
    if (!request) return;

    const status = mapTransferStatus(event.status);
    if (status === request.status) return; // nothing changed

    const updated = await this.repo.update(request.id, { status });
    this.publishUpdated(updated);
  }

  /**
   * Settle a transfer by READ-BACK: given a provider transfer id (e.g. from an
   * Inter webhook or a manual "sync" click), find OUR request, fetch the real
   * status from the provider and apply it. Unknown ids and no-op statuses are
   * silently ignored (safe to call from an untrusted webhook). Returns the
   * (possibly updated) request, or null when the id isn't one of ours.
   */
  async reconcileTransfer(
    transferId: string,
  ): Promise<ReimbursementRequest | null> {
    const request = await this.repo.findByTransferId(transferId);
    if (!request) return null;
    if (!this.statusReader) return request;

    const remote = await this.statusReader.getTransferStatus(transferId);
    if (!remote) return request;

    const status = mapTransferStatus(remote.status);
    if (status === request.status) return request; // nothing changed

    const updated = await this.repo.update(request.id, { status });
    this.publishUpdated(updated);
    return updated;
  }

  /**
   * Auto-settle still-processing (APPROVED) reimbursements by read-back — called
   * on page load so settlement doesn't depend on the provider webhook arriving.
   * Capped + best-effort.
   */
  async reconcilePending(limit = 10): Promise<void> {
    const approved = await this.repo.listAll("APPROVED");
    const pending = approved
      .filter((r) => r.transferId)
      .slice(0, limit);
    for (const r of pending) {
      try {
        await this.reconcileTransfer(r.transferId as string);
      } catch {
        // provider hiccup — leave it for the next load/sync
      }
    }
  }

  private async mustFind(id: string): Promise<ReimbursementRequest> {
    const request = await this.repo.findById(id);
    if (!request) throw new NotFoundError("Reimbursement", id);
    return request;
  }

  private publishUpdated(r: ReimbursementRequest): void {
    this.events.publish({
      type: "reimbursement.updated",
      payload: {
        id: r.id,
        customerId: r.customerId,
        rentalId: r.rentalId,
        status: r.status,
      },
    });
  }
}
