import { NotFoundError, ValidationError } from "../shared/errors";
import { isCompanyOwnAccount } from "../shared/company-match";
import type { CompanyRepository } from "../companies/company.repository";
import type { EventBus } from "../ports/event-bus.port";
import type { PaymentReadPort } from "../ports/payment-read.port";
import type {
  TransferGateway,
  TransferStatusReader,
} from "../ports/transfer-gateway.port";
import { PIX_KEY_TYPES, type PixKeyType } from "../reimbursements/reimbursement.entity";
import {
  mapProviderTransferStatus,
  transferSourceLabel,
  type Transfer,
  type TransferSourceAccount,
} from "./transfer.entity";
import type {
  TransferDestination,
  TransferRepository,
} from "./transfer.repository";

export interface EmitTransferCommand {
  sourceAccount: TransferSourceAccount;
  amount: number;
  pixKey: string;
  pixKeyType: PixKeyType;
  description: string;
  customerId?: string | null;
  userId: string;
  /** Name of the staff who emitted it — stamped into the description. */
  userName: string;
}

/** Stamp WHO emitted the transfer into the stored description (audit for the contador). */
export function stampAuthor(description: string, userName: string): string {
  const who = userName.trim();
  return who ? `${description.trim()} · por ${who}` : description.trim();
}

/** Owner snapshot returned by a pre-send DICT validation. */
export interface PixKeyValidation {
  ownerName: string;
  ownerDocument: string | null;
  bank: string | null;
  /** Destination is one of the company's OWN accounts (the Asaas sweep rule). */
  isCompanyAccount: boolean;
}

/**
 * Platform-emitted pix-out (avulso). Moves REAL money — always staff-triggered,
 * validates the destination (DICT) and the source-account balance before sending,
 * and records OUR description for the accountant. The source account is explicit
 * (only INTER executes today; ASAAS is receive-only for third parties; C6 has no
 * API). Reimbursement payouts keep going through ReimbursementService.
 */
export class TransferService {
  constructor(
    private readonly repo: TransferRepository,
    /** Executors by account (only the configured/available ones). */
    private readonly gateways: Partial<
      Record<TransferSourceAccount, TransferGateway>
    >,
    /** Available balance per account (guards against overdrawing). */
    private readonly balanceProviders: Partial<
      Record<TransferSourceAccount, () => Promise<number | null>>
    >,
    /** DICT lookup (via Asaas) — independent of who executes the pix. */
    private readonly paymentReader: PaymentReadPort,
    /**
     * Read-back readers BY SOURCE ACCOUNT — the authoritative status of an Asaas
     * transfer only exists at the Asaas (asking the Inter about it returns 404).
     */
    private readonly statusReaders: Partial<
      Record<TransferSourceAccount, TransferStatusReader>
    >,
    private readonly companies: CompanyRepository,
    private readonly events: EventBus,
  ) {}

  listAll(): Promise<Transfer[]> {
    return this.repo.listAll();
  }

  recentDestinations(): Promise<TransferDestination[]> {
    return this.repo.recentDestinations();
  }

  /** Pre-send DICT validation: confirms the destination owner before moving money. */
  async validatePixKey(
    pixKeyType: PixKeyType,
    pixKey: string,
  ): Promise<PixKeyValidation> {
    const key = pixKey.trim();
    if (!key) throw new ValidationError("Informe a chave pix de destino");
    if (!PIX_KEY_TYPES.includes(pixKeyType)) {
      throw new ValidationError("Tipo de chave pix inválido");
    }
    const owner = await this.paymentReader.lookupPixKey(pixKeyType, key);
    if (!owner) {
      throw new ValidationError(
        "Chave pix não encontrada. Confira a chave e o tipo.",
      );
    }
    const company = await this.companies.getCurrent();
    return {
      ownerName: owner.ownerName,
      ownerDocument: owner.ownerDocument,
      bank: owner.bank,
      isCompanyAccount: company
        ? isCompanyOwnAccount(
            { name: owner.ownerName, document: owner.ownerDocument },
            company,
          )
        : false,
    };
  }

  /** Emit an ad-hoc pix. Validates destination + balance, sends, and records it. */
  async emitAdhoc(cmd: EmitTransferCommand): Promise<Transfer> {
    const amount = Number(cmd.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new ValidationError("Informe um valor maior que zero");
    }
    const description = cmd.description.trim();
    if (description.length < 3) {
      throw new ValidationError("Descreva a transferência (para o contador)");
    }
    const pixKey = cmd.pixKey.trim();
    const label = transferSourceLabel(cmd.sourceAccount);

    const gateway = this.gateways[cmd.sourceAccount];
    if (!gateway) {
      throw new ValidationError(
        `A conta ${label} não envia pix pelo sistema (sem integração).`,
      );
    }

    // Balance guard: never emit blind.
    const balanceOf = this.balanceProviders[cmd.sourceAccount];
    if (balanceOf) {
      const available = await balanceOf();
      if (available != null && available < amount) {
        throw new ValidationError(
          `Saldo insuficiente na conta ${label}: disponível R$ ${available
            .toFixed(2)
            .replace(".", ",")} para uma transferência de R$ ${amount
            .toFixed(2)
            .replace(".", ",")}.`,
        );
      }
    }

    // Confirm the destination (owner snapshot) before moving money.
    const owner = await this.validatePixKey(cmd.pixKeyType, pixKey);

    // Sweep rule: Asaas is receive-only for third parties — from Asaas the pix may
    // ONLY go to one of the company's OWN accounts (Inter/C6). We enforce it by
    // matching the DICT owner to the company (name/CNPJ).
    if (cmd.sourceAccount === "ASAAS" && !owner.isCompanyAccount) {
      const company = await this.companies.getCurrent();
      if (!company) {
        throw new ValidationError(
          "Cadastre os dados da empresa (CNPJ e razão social) em Empresa para varrer o Asaas.",
        );
      }
      const ours = [company.tradeName, company.legalName]
        .filter(Boolean)
        .join(" / ");
      const theirs = [owner.ownerName, owner.ownerDocument]
        .filter(Boolean)
        .join(" · ");
      throw new ValidationError(
        `Do Asaas o pix só pode ir para uma conta da própria empresa (${ours} · ${company.document}). ` +
          `O destino informado é ${theirs}. Para pagar terceiros, use o Inter.`,
      );
    }

    // Record first (so we have an id for idempotency + an audit trail even if the
    // pix call fails).
    const record = await this.repo.create({
      sourceAccount: cmd.sourceAccount,
      purpose: "ADHOC",
      amount,
      pixKey,
      pixKeyType: cmd.pixKeyType,
      pixOwnerName: owner.ownerName,
      // WHO emitted it goes into the description (audit for the contador).
      description: stampAuthor(description, cmd.userName),
      customerId: cmd.customerId ?? null,
      status: "PROCESSING",
      createdByUserId: cmd.userId,
    });

    try {
      const result = await gateway.createTransfer({
        value: amount,
        pixKey,
        pixKeyType: cmd.pixKeyType,
        description,
        idempotencyKey: record.id,
      });
      const updated = await this.repo.update(record.id, {
        externalTransferId: result.id,
        status: mapProviderTransferStatus(result.status),
      });
      this.publish(updated);
      return updated;
    } catch (error) {
      await this.repo.update(record.id, { status: "FAILED" });
      throw error;
    }
  }

  /**
   * Auto-settle the still-processing transfers by read-back (called on page load,
   * so settlement doesn't depend on the provider webhook arriving). Capped +
   * best-effort: a provider hiccup on one never breaks the page.
   */
  async reconcilePending(limit = 10): Promise<void> {
    const all = await this.repo.listAll();
    const pending = all
      .filter((t) => t.status === "PROCESSING" && t.externalTransferId)
      .slice(0, limit);
    for (const t of pending) {
      try {
        await this.reconcileRecord(t);
      } catch {
        // provider hiccup (rate limit/5xx) — leave it for the next load/sync
      }
    }
  }

  /** Settle a transfer by read-back (from a "sync" click). */
  async reconcile(id: string): Promise<Transfer> {
    const transfer = await this.repo.findById(id);
    if (!transfer) throw new NotFoundError("Transferência", id);
    if (!transfer.externalTransferId) {
      throw new ValidationError(
        "Esta transferência não chegou a ser criada no provedor — não há status para consultar.",
      );
    }
    if (!this.statusReaders[transfer.sourceAccount]) {
      throw new ValidationError(
        `A conta ${transferSourceLabel(
          transfer.sourceAccount,
        )} não permite consultar o status pelo sistema.`,
      );
    }
    return this.reconcileRecord(transfer);
  }

  /** Settle from an inbound webhook (by the provider's transfer id). No-op if unknown. */
  async reconcileByExternalId(externalTransferId: string): Promise<boolean> {
    const transfer = await this.repo.findByExternalId(externalTransferId);
    if (!transfer) return false;
    await this.reconcileRecord(transfer);
    return true;
  }

  private async reconcileRecord(transfer: Transfer): Promise<Transfer> {
    // Ask the provider the money actually left from (per source account).
    const reader = this.statusReaders[transfer.sourceAccount];
    if (!transfer.externalTransferId || !reader) return transfer;
    const remote = await reader.getTransferStatus(transfer.externalTransferId);
    if (!remote) return transfer;
    const status = mapProviderTransferStatus(remote.status);
    if (status === transfer.status) return transfer;
    const updated = await this.repo.update(transfer.id, { status });
    this.publish(updated);
    return updated;
  }

  private publish(t: Transfer): void {
    this.events.publish({
      type: "transfer.updated",
      payload: {
        id: t.id,
        customerId: t.customerId,
        status: t.status,
      },
    });
  }
}
