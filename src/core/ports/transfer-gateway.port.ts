import type { CreateTransferInput } from "./payment-gateway.port";

/**
 * Outbound port for executing a pix-out transfer (reimbursement payout),
 * extracted from the payment gateway so the executor can be swapped independently
 * of the charge/NF provider. Asaas implements it (it already had createTransfer);
 * Banco Inter implements it too (pix out is free at the Inter). The composition
 * root decides which rail a reimbursement uses — see RoutingTransferGateway.
 */
export interface TransferGateway {
  /**
   * Fire a pix-out transfer to a pix key. Debits the provider account balance;
   * the provider's webhook (or a reconcile) later settles the status.
   */
  createTransfer(
    input: CreateTransferInput,
  ): Promise<{ id: string; status: string }>;
}

/**
 * Reads the authoritative status of a transfer straight from the provider. Used
 * to settle a reimbursement by READ-BACK: a webhook only tells us WHICH transfer
 * changed; the real status comes from this authenticated call — so a spoofed
 * webhook can never set a false status. Returns null when the id is unknown.
 */
export interface TransferStatusReader {
  getTransferStatus(
    providerTransferId: string,
  ): Promise<{ status: string } | null>;
}
