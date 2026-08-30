import { NotFoundError, ValidationError } from "../shared/errors";
import type { PaymentReadPort } from "../ports/payment-read.port";
import {
  PIX_KEY_TYPES,
  type PixKeyType,
} from "../reimbursements/reimbursement.entity";
import type { PixKeyOwner } from "../ports/payment-read.port";
import type { WalletMethod } from "./wallet-method.entity";
import type { WalletMethodRepository } from "./wallet-method.repository";

export interface AddPixMethodCommand {
  customerId: string;
  pixKey: string;
  pixKeyType: PixKeyType;
  label?: string | null;
}

/**
 * A customer's wallet of payment methods. Today only PIX, validated against the
 * provider's DICT at save (we snapshot the resolved owner/bank), so a stored
 * method is always a confirmed destination. Managed by the customer (portal) and
 * by staff (useful to backfill existing customers).
 */
export class WalletService {
  constructor(
    private readonly repo: WalletMethodRepository,
    private readonly reader: PaymentReadPort,
  ) {}

  /**
   * Add a PIX method, validating the key via DICT first. The resolved owner is
   * snapshotted. First method of a customer becomes the default.
   */
  async addPixMethod(command: AddPixMethodCommand): Promise<WalletMethod> {
    const pixKey = command.pixKey.trim();
    if (!pixKey) throw new ValidationError("Informe a chave pix");
    if (!PIX_KEY_TYPES.includes(command.pixKeyType)) {
      throw new ValidationError("Tipo de chave pix inválido");
    }

    const owner = await this.reader.lookupPixKey(command.pixKeyType, pixKey);
    if (!owner) {
      throw new ValidationError(
        "Chave pix não encontrada — confira o tipo e o valor da chave",
      );
    }

    const isFirst = (await this.repo.countByCustomer(command.customerId)) === 0;
    return this.repo.createPix({
      customerId: command.customerId,
      label: command.label?.trim() || null,
      isDefault: isFirst,
      pixKey: owner.key || pixKey,
      pixKeyType: command.pixKeyType,
      ownerName: owner.ownerName,
      ownerDocument: owner.ownerDocument,
      bank: owner.bank,
      validatedAt: new Date(),
    });
  }

  /**
   * Resolve a pix key's owner WITHOUT saving — for the "verificar chave" preview
   * so the customer confirms who they're adding before it's stored.
   */
  async previewPixKey(type: PixKeyType, key: string): Promise<PixKeyOwner | null> {
    const pixKey = key.trim();
    if (!pixKey || !PIX_KEY_TYPES.includes(type)) return null;
    return this.reader.lookupPixKey(type, pixKey);
  }

  listByCustomer(customerId: string): Promise<WalletMethod[]> {
    return this.repo.listByCustomer(customerId);
  }

  async getOwned(methodId: string, customerId: string): Promise<WalletMethod> {
    const method = await this.repo.findById(methodId);
    if (!method || method.customerId !== customerId) {
      throw new NotFoundError("Método de pagamento", methodId);
    }
    return method;
  }

  async setDefault(customerId: string, methodId: string): Promise<void> {
    await this.getOwned(methodId, customerId);
    await this.repo.clearDefault(customerId);
    await this.repo.setDefault(methodId);
  }

  async remove(customerId: string, methodId: string): Promise<void> {
    const method = await this.getOwned(methodId, customerId);
    await this.repo.delete(methodId);
    // Promote another method to default if we removed the default one.
    if (method.isDefault) {
      const rest = await this.repo.listByCustomer(customerId);
      if (rest[0]) await this.repo.setDefault(rest[0].id);
    }
  }
}
