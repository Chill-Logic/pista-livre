import type { CreateTransferInput } from "@/core/ports/payment-gateway.port";
import type { TransferGateway } from "@/core/ports/transfer-gateway.port";
import type { InterBankProvider } from "@/infra/banking/inter.provider";

/**
 * Chooses the pix-out rail per call: the Inter when its integration is fully
 * configured (pix is free there), otherwise the fallback (Asaas). Config resolves
 * per call, so enabling the Inter in the UI reroutes payouts without a deploy and
 * without touching the reimbursement domain (it depends only on TransferGateway).
 */
export class RoutingTransferGateway implements TransferGateway {
  constructor(
    private readonly inter: InterBankProvider,
    private readonly fallback: TransferGateway,
  ) {}

  async createTransfer(
    input: CreateTransferInput,
  ): Promise<{ id: string; status: string }> {
    if (await this.inter.isConfigured()) {
      return this.inter.createTransfer(input);
    }
    return this.fallback.createTransfer(input);
  }
}
