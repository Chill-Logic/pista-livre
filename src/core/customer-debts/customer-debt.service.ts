import type { PaymentRepository } from "../payments/payment.repository";
import { segmentOn } from "../rentals/rate-segments";
import type { RentReceiptRepository } from "../rentals/rent-receipt.repository";
import { buildDailyRentStatement } from "../rentals/rent-statement";
import type { RentalRepository } from "../rentals/rental.repository";
import { todayCalendarInBrasilia } from "../shared/date";
import { NotFoundError, ValidationError } from "../shared/errors";
import {
  amortizeCustomerDebts,
  CUSTOMER_DEBT_ORIGINS,
  rentDebtContributions,
  type AppliedContribution,
  type CustomerDebt,
  type CustomerDebtOrigin,
  type CustomerDebtPayment,
  type DebtContribution,
  type DebtStanding,
} from "./customer-debt.entity";
import type { CustomerDebtRepository } from "./customer-debt.repository";

const CENT = 0.005;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A situação de todos os débitos de um cliente, hoje. */
export interface CustomerDebtsOverview {
  standings: (DebtStanding & { payments: CustomerDebtPayment[] })[];
  totalBalance: number;
  /** Parcela de débito por semana, somando as locações ativas, hoje. */
  weeklyShare: number;
  /** Cada pedaço de diária que foi para débito, por locação e dia. */
  applied: AppliedContribution[];
}

export interface CustomerDebtInput {
  origin: string;
  description?: string | null;
  amount: number;
  incurredAt: string;
  startsAt: string;
  notes?: string | null;
}

/**
 * Débitos do cliente com a gente. Quanto já foi pago é DERIVADO: a parte da
 * diária para débito (linha do tempo da locação) aplicada aos pagamentos de
 * aluguel reais, mais os pagamentos diretos. Nada disso é guardado — mudar um
 * valor daqui para a frente não reescreve o que já foi abatido.
 */
export class CustomerDebtService {
  constructor(
    private readonly repo: CustomerDebtRepository,
    private readonly rentals: RentalRepository,
    private readonly payments: PaymentRepository,
    private readonly receipts: RentReceiptRepository,
  ) {}

  async overview(customerId: string): Promise<CustomerDebtsOverview> {
    const debts = await this.repo.listByCustomer(customerId);
    const [payments, rentals] = await Promise.all([
      this.repo.listPayments(debts.map((d) => d.id)),
      this.rentals.listByCustomer(customerId),
    ]);
    const today = todayCalendarInBrasilia();

    // A parte da diária só existe na diária; o extrato (o mesmo do cliente)
    // diz quanto de cada dia foi pago.
    const daily = rentals.filter((r) => r.ratePeriod === "DAILY");
    const contributions: DebtContribution[] = [];
    for (const rental of daily) {
      const [charges, receipts] = await Promise.all([
        this.payments.listByRental(rental.id),
        this.receipts.listByRental(rental.id),
      ]);
      const statement = buildDailyRentStatement({ rental, charges, receipts, today });
      if (statement) {
        contributions.push(...rentDebtContributions(rental.id, statement.days));
      }
    }

    const { standings, applied } = amortizeCustomerDebts({
      debts,
      payments,
      contributions,
    });
    const weeklyShare = rentals
      .filter((r) => r.status === "ACTIVE" && r.ratePeriod === "DAILY")
      .reduce((s, r) => s + segmentOn(r, today).debtSharePerWeek, 0);

    return {
      standings: standings.map((s) => ({
        ...s,
        payments: payments.filter((p) => p.debtId === s.debt.id),
      })),
      totalBalance: Math.round(standings.reduce((s, d) => s + d.balance, 0) * 100) / 100,
      weeklyShare,
      applied,
    };
  }

  findById(id: string): Promise<CustomerDebt | null> {
    return this.repo.findById(id);
  }

  byIds(ids: string[]): Promise<CustomerDebt[]> {
    return this.repo.byIds(ids);
  }

  async create(
    customerId: string,
    input: CustomerDebtInput,
    createdByUserId: string | null,
  ): Promise<CustomerDebt> {
    return this.repo.create({
      customerId,
      ...validate(input),
      createdByUserId,
    });
  }

  async update(id: string, input: CustomerDebtInput): Promise<CustomerDebt> {
    const debt = await this.repo.findById(id);
    if (!debt) throw new NotFoundError("Débito", id);
    const data = validate(input);
    // O valor não pode ficar abaixo do que já foi pago — o histórico de
    // abatimento é dos pagamentos, não deste número.
    const { standings } = await this.overview(debt.customerId);
    const standing = standings.find((s) => s.debt.id === id);
    const paid = standing ? standing.paidFromRent + standing.paidDirect : 0;
    if (data.amount + CENT < paid) {
      throw new ValidationError(
        "O valor não pode ficar abaixo do que o cliente já pagou deste débito",
      );
    }
    return this.repo.update(id, data);
  }

  async delete(id: string): Promise<CustomerDebt> {
    const debt = await this.repo.findById(id);
    if (!debt) throw new NotFoundError("Débito", id);
    await this.repo.delete(id);
    return debt;
  }

  /** Pagamento direto (à vista, fora da diária). Pagar mais do que falta é barrado. */
  async addPayment(
    debtId: string,
    input: { amount: number; paidAt: string; notes?: string | null },
    createdByUserId: string | null,
  ): Promise<CustomerDebtPayment> {
    const debt = await this.repo.findById(debtId);
    if (!debt) throw new NotFoundError("Débito", debtId);
    if (!(input.amount > 0)) throw new ValidationError("Informe o valor pago");
    if (!DATE_RE.test(input.paidAt)) throw new ValidationError("Informe o dia do pagamento");
    const { standings } = await this.overview(debt.customerId);
    const balance = standings.find((s) => s.debt.id === debtId)?.balance ?? 0;
    if (input.amount > balance + CENT) {
      throw new ValidationError("O valor é maior do que falta deste débito");
    }
    return this.repo.addPayment({
      debtId,
      amount: input.amount,
      paidAt: new Date(`${input.paidAt}T00:00:00Z`),
      notes: input.notes?.trim() || null,
      createdByUserId,
    });
  }

  async removePayment(id: string): Promise<CustomerDebtPayment> {
    const payment = await this.repo.findPayment(id);
    if (!payment) throw new NotFoundError("Pagamento", id);
    await this.repo.deletePayment(id);
    return payment;
  }
}

function validate(input: CustomerDebtInput) {
  if (!CUSTOMER_DEBT_ORIGINS.includes(input.origin as CustomerDebtOrigin)) {
    throw new ValidationError("Escolha a origem do débito");
  }
  if (!(input.amount > 0)) throw new ValidationError("Informe o valor do débito");
  if (!DATE_RE.test(input.incurredAt)) throw new ValidationError("Informe o dia do fato");
  if (!DATE_RE.test(input.startsAt)) {
    throw new ValidationError("Informe a partir de quando abate");
  }
  return {
    origin: input.origin as CustomerDebtOrigin,
    description: input.description?.trim() || null,
    amount: input.amount,
    incurredAt: new Date(`${input.incurredAt}T00:00:00Z`),
    startsAt: new Date(`${input.startsAt}T00:00:00Z`),
    notes: input.notes?.trim() || null,
  };
}
