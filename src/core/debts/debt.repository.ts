import type {
  Debt,
  DebtInterestPeriod,
  DebtLenderType,
  DebtPayment,
} from "./debt.entity";

export interface CreateDebtData {
  lenderType: DebtLenderType;
  lenderCustomerId: string | null;
  lenderSupplierId: string | null;
  lenderUserId: string | null;
  lenderName: string;
  principal: number;
  interestPercent: number | null;
  interestPeriod: DebtInterestPeriod;
  borrowedAt: Date;
  dueDate: Date | null;
  notes: string | null;
  createdByUserId: string | null;
}

/** O credor é imutável — trocar de credor é outra dívida, não uma edição. */
export type UpdateDebtData = Omit<
  CreateDebtData,
  | "lenderType"
  | "lenderCustomerId"
  | "lenderSupplierId"
  | "lenderUserId"
  | "createdByUserId"
>;

export interface CreateDebtPaymentData {
  debtId: string;
  amount: number;
  paidAt: Date;
  notes: string | null;
  createdByUserId: string | null;
}

export interface DebtRepository {
  /** Todas as dívidas com seus pagamentos, mais recentes primeiro. */
  list(): Promise<Debt[]>;
  findById(id: string): Promise<Debt | null>;
  create(data: CreateDebtData): Promise<Debt>;
  update(id: string, data: UpdateDebtData): Promise<Debt>;
  delete(id: string): Promise<void>;
  addPayment(data: CreateDebtPaymentData): Promise<DebtPayment>;
  findPaymentById(id: string): Promise<DebtPayment | null>;
  deletePayment(id: string): Promise<void>;
}
