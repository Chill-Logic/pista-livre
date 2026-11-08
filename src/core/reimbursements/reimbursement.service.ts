import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import type { EventBus } from "../ports/event-bus.port";
import type {
  TransferGateway,
  TransferStatusReader,
} from "../ports/transfer-gateway.port";
import type { TransferWebhookEvent } from "../ports/payment-gateway.port";
import {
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
  reason: string;
  pixKey: string;
  pixKeyType: PixKeyType;
}

/**
 * Reimbursement (pix out) use-cases. A customer requests a refund in the portal;
 * staff approves — which fires a transfer at the provider — or rejects. Approval
 * is the ONLY place we move money out, always staff-triggered (never automated).
 * The transfer webhook later settles the request to PAID/FAILED.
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
   * Approve a request: fire the pix transfer at the provider, then persist the
   * transfer id + move to APPROVED (or PAID if the provider already settled it).
   * Only PENDING requests can be approved. Staff may correct the destination
   * pix key at approval time (e.g. the customer's key wasn't found) — the key
   * actually used is persisted on the request.
   */
  async approve(
    id: string,
    userId: string,
    override?: { pixKey?: string; pixKeyType?: PixKeyType },
  ): Promise<ReimbursementRequest> {
    const request = await this.mustFind(id);
    if (!isReviewable(request.status)) {
      throw new ValidationError("Solicitação já foi analisada");
    }

    const pixKey = (override?.pixKey ?? request.pixKey).trim();
    const pixKeyType = override?.pixKeyType ?? request.pixKeyType;
    if (!pixKey) throw new ValidationError("Informe a chave pix de destino");
    if (!PIX_KEY_TYPES.includes(pixKeyType)) {
      throw new ValidationError("Tipo de chave pix inválido");
    }

    const transfer = await this.gateway.createTransfer({
      value: request.amount,
      pixKey,
      pixKeyType,
      description: `Reembolso ${request.rentalCode ?? ""}`.trim(),
      // Idempotent at the provider: a retried approval never double-pays.
      idempotencyKey: request.id,
    });

    const updated = await this.repo.update(id, {
      status: mapTransferStatus(transfer.status),
      transferId: transfer.id,
      reviewedByUserId: userId,
      reviewedAt: new Date(),
      // Persist the key actually used (may differ from what the customer sent).
      pixKey,
      pixKeyType,
    });

    this.publishUpdated(updated);
    return updated;
  }

  /** Reject a request with a note. Only PENDING requests can be rejected. */
  async reject(
    id: string,
    userId: string,
    note: string,
  ): Promise<ReimbursementRequest> {
    const request = await this.mustFind(id);
    if (!isReviewable(request.status)) {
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
   * hand — money never leaves through here). PENDING or FAILED only: an
   * APPROVED one still has a transfer in flight. `paidAt` is a calendar date
   * (midnight UTC); the amount may differ from what was asked (partial/rounded).
   */
  async markPaid(
    id: string,
    userId: string,
    command: { paidAt: Date; paidAmount: number; note?: string | null },
  ): Promise<ReimbursementRequest> {
    const request = await this.mustFind(id);
    if (request.status !== "PENDING" && request.status !== "FAILED") {
      throw new ConflictError(
        request.status === "PAID"
          ? "Este reembolso já está pago"
          : "Este reembolso não pode mais ser marcado como pago",
      );
    }
    const paidAmount = Number(command.paidAmount);
    if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
      throw new ValidationError("Dados inválidos", {
        paidAmount: "Informe o valor pago",
      });
    }
    if (Number.isNaN(command.paidAt.getTime())) {
      throw new ValidationError("Dados inválidos", {
        paidAt: "Informe a data do pagamento",
      });
    }

    const updated = await this.repo.update(id, {
      status: "PAID",
      paidAt: command.paidAt,
      paidAmount,
      paidNote: command.note?.trim() || null,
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
    if (!request) throw new NotFoundError("Solicitação de reembolso", id);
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
