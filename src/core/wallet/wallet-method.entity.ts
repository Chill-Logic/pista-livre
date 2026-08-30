import type { PixKeyType } from "../reimbursements/reimbursement.entity";

export const WALLET_METHOD_TYPES = ["PIX", "CARD"] as const;
export type WalletMethodType = (typeof WALLET_METHOD_TYPES)[number];

/**
 * A method in a customer's wallet: where a reimbursement pix is sent (PIX) or,
 * in the future, a tokenized card. PIX methods carry a validated snapshot of the
 * key owner (resolved via DICT at save), so the destination is always confirmed.
 */
export interface WalletMethod {
  id: string;
  customerId: string;
  type: WalletMethodType;
  label: string | null;
  isDefault: boolean;
  active: boolean;
  // PIX
  pixKey: string | null;
  pixKeyType: PixKeyType | null;
  ownerName: string | null;
  ownerDocument: string | null;
  bank: string | null;
  validatedAt: Date | null;
  // CARD (future)
  cardToken: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  cardHolder: string | null;
  createdAt: Date;
  updatedAt: Date;
}
