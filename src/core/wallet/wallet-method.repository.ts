import type { PixKeyType } from "../reimbursements/reimbursement.entity";
import type { WalletMethod } from "./wallet-method.entity";

export interface CreatePixMethodData {
  customerId: string;
  label: string | null;
  isDefault: boolean;
  pixKey: string;
  pixKeyType: PixKeyType;
  ownerName: string | null;
  ownerDocument: string | null;
  bank: string | null;
  validatedAt: Date;
}

/** Outbound port for wallet-method persistence. */
export interface WalletMethodRepository {
  createPix(data: CreatePixMethodData): Promise<WalletMethod>;
  findById(id: string): Promise<WalletMethod | null>;
  listByCustomer(customerId: string): Promise<WalletMethod[]>;
  countByCustomer(customerId: string): Promise<number>;
  /** Clear the default flag on all of a customer's methods. */
  clearDefault(customerId: string): Promise<void>;
  setDefault(id: string): Promise<void>;
  delete(id: string): Promise<void>;
}
