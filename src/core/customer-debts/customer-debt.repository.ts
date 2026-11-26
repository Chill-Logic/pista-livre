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
