import type {
  Debt,
  DebtInterestBase,
  DebtKind,
  DebtInterestMode,
  DebtInterestPeriod,
  DebtLenderType,
  DebtPayment,
} from "./debt.entity";

/** Credor resolvido pelo serviço (nome já conferido no cadastro). */
export interface DebtLenderData {
  type: DebtLenderType;
  customerId: string | null;
  supplierId: string | null;
  userId: string | null;
  name: string;
}

export interface CreateDebtData {
  /** 1..N credores, na ordem informada. */
  lenders: DebtLenderData[];
  kind: DebtKind;
  /** Veículo a que a dívida se refere (null = da empresa). */
  vehicleId: string | null;
  /** Se a parcela pesa no custo mensal da projeção. */
  countsAsCost: boolean;
  principal: number;
  interestPercent: number | null;
  interestPeriod: DebtInterestPeriod;
  interestMode: DebtInterestMode;
  interestBase: DebtInterestBase;
  borrowedAt: Date;
  dueDate: Date | null;
  installments: number;
  notes: string | null;
  createdByUserId: string | null;
}

/** Tudo é editável menos quem registrou a dívida (isso é histórico). Os
 *  credores são SUBSTITUÍDOS pela lista enviada (não é um merge). */
export type UpdateDebtData = Omit<CreateDebtData, "createdByUserId">;

export interface CreateDebtPaymentData {
  debtId: string;
  amount: number;
  /** Quanto do valor foi multa/juros (não abate a dívida). */
  surcharge: number;
  /** Desconto obtido (abate sem sair do caixa). */
  discount: number;
  /** Boleto pago, em 44 dígitos canônicos (null quando não houve). */
  barcode: string | null;
  paidAt: Date;
  notes: string | null;
  createdByUserId: string | null;
}

/** Um pagamento com os credores da dívida (para rotular a pasta/anexo). */
export interface DebtPaymentWithLender extends DebtPayment {
  lenderName: string;
}

export interface DebtRepository {
  /** Todas as dívidas com seus pagamentos, mais recentes primeiro. */
  list(): Promise<Debt[]>;
  findById(id: string): Promise<Debt | null>;
  /** Dívidas atribuídas a um veículo (seção na tela dele). */
  listByVehicle(vehicleId: string): Promise<Debt[]>;
  /** Dívidas por id (navegador de documentos rotula a pasta com o credor). */
  byIds(ids: string[]): Promise<Debt[]>;
  create(data: CreateDebtData): Promise<Debt>;
  update(id: string, data: UpdateDebtData): Promise<Debt>;
  delete(id: string): Promise<void>;
  addPayment(data: CreateDebtPaymentData): Promise<DebtPayment>;
  /** Pagamentos por id, com o credor junto (navegador de documentos). */
  paymentsByIds(ids: string[]): Promise<DebtPaymentWithLender[]>;
  findPaymentById(id: string): Promise<DebtPayment | null>;
  /**
   * Um pagamento já lançado com este código de barras, em QUALQUER dívida — um
   * boleto pago na dívida errada continua sendo o mesmo boleto pago.
   */
  findPaymentByBarcode(barcode: string): Promise<DebtPayment | null>;
  deletePayment(id: string): Promise<void>;
}
