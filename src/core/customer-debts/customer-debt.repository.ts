import type { RentCredit } from "../rentals/rental.entity";
import type {
  CustomerDebt,
  CustomerDebtOrigin,
  CustomerDebtPayment,
} from "./customer-debt.entity";

export interface CustomerDebtData {
  customerId: string;
  origin: CustomerDebtOrigin;
  description: string | null;
  amount: number;
  incurredAt: Date;
  startsAt: Date;
  notes: string | null;
  maintenanceId?: string | null;
  expenseId?: string | null;
  createdByUserId: string | null;
}

export interface CustomerDebtRepository {
  create(data: CustomerDebtData): Promise<CustomerDebt>;
  update(
    id: string,
    data: Omit<CustomerDebtData, "customerId" | "createdByUserId" | "maintenanceId" | "expenseId">,
  ): Promise<CustomerDebt>;
  findById(id: string): Promise<CustomerDebt | null>;
  byIds(ids: string[]): Promise<CustomerDebt[]>;
  listByCustomer(customerId: string): Promise<CustomerDebt[]>;
  delete(id: string): Promise<void>;
  /**
   * ONE transaction: creates the debt and appends to the rental the rent
   * credit pointing at it (`credit.debtId` filled here). Either both or none.
   */
  createWithRentCredit(
    data: CustomerDebtData,
    rentalId: string,
    credit: Omit<RentCredit, "debtId">,
  ): Promise<CustomerDebt>;
  /** ONE transaction: removes the rental's rent credit and deletes the debt. */
  deleteWithRentCredit(id: string, rentalId: string, creditId: string): Promise<void>;

  addPayment(data: {
    debtId: string;
    amount: number;
    paidAt: Date;
    notes: string | null;
    createdByUserId: string | null;
  }): Promise<CustomerDebtPayment>;
  findPayment(id: string): Promise<CustomerDebtPayment | null>;
  listPayments(debtIds: string[]): Promise<CustomerDebtPayment[]>;
  deletePayment(id: string): Promise<void>;
}
