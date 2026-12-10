import type { RentReceipt } from "./rent-receipt.entity";

export interface CreateRentReceiptData {
  rentalId: string;
  amount: number;
  receivedAt: Date;
  notes: string | null;
  createdByUserId: string | null;
  /** The bank statement line this pix is (reconciliation). Unique. */
  bankKey?: string | null;
}

export interface RentReceiptRepository {
  create(data: CreateRentReceiptData): Promise<RentReceipt>;
  /** Do mais antigo ao mais novo (data do pix, depois ordem de lançamento). */
  listByRental(rentalId: string): Promise<RentReceipt[]>;
  findById(id: string): Promise<RentReceipt | null>;
  delete(id: string): Promise<void>;
}
