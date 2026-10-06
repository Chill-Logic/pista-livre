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

/** Tudo é editável menos quem registrou a dívida (isso é histórico). */
export type UpdateDebtData = Omit<CreateDebtData, "createdByUserId">;

export interface CreateDebtPaymentData {
  debtId: string;
  amount: number;
  paidAt: Date;
  notes: string | null;
  createdByUserId: string | null;
}

/** Um pagamento com o nome do credor da dívida (para rotular a pasta/anexo). */
export interface DebtPaymentWithLender extends DebtPayment {
  lenderName: string;
}

export interface DebtRepository {
  /** Todas as dívidas com seus pagamentos, mais recentes primeiro. */
  list(): Promise<Debt[]>;
  findById(id: string): Promise<Debt | null>;
  /** Dívidas por id (navegador de documentos rotula a pasta com o credor). */
  byIds(ids: string[]): Promise<Debt[]>;
  create(data: CreateDebtData): Promise<Debt>;
  update(id: string, data: UpdateDebtData): Promise<Debt>;
  delete(id: string): Promise<void>;
  addPayment(data: CreateDebtPaymentData): Promise<DebtPayment>;
  /** Pagamentos por id, com o credor junto (navegador de documentos). */
  paymentsByIds(ids: string[]): Promise<DebtPaymentWithLender[]>;
  findPaymentById(id: string): Promise<DebtPayment | null>;
  deletePayment(id: string): Promise<void>;
}
