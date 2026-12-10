import { randomUUID } from "node:crypto";
import type { PaymentRepository } from "../payments/payment.repository";
import { segmentOn, weeklyDebtShare } from "../rentals/rate-segments";
import type { RentReceiptRepository } from "../rentals/rent-receipt.repository";
import { buildRentStatement } from "../rentals/rent-statement";
import type { RentalRepository } from "../rentals/rental.repository";
import type { Rental } from "../rentals/rental.entity";
import { todayCalendarInBrasilia, todayISOInBrasilia } from "../shared/date";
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
  /**
   * Aluguel em aberto das locações ENCERRADAS — derivado do razão, nunca
   * gravado: pagar na locação (pix, baixa, link) diminui sozinho. Transferir
   * para um débito zera a locação e o valor passa a viver só no débito.
   */
  rentBalances: RentBalance[];
  /** Débitos + aluguel em aberto das encerradas: tudo o que o cliente deve. */
  totalOwed: number;
  /** Débito → a locação de onde o saldo foi transferido. */
  transferredFrom: Record<string, { rentalId: string; code: string }>;
}

export interface RentBalance {
  rentalId: string;
  code: string;
  endDate: Date | null;
  balance: number;
}

/** A locação cujo saldo virou este débito (o desconto que aponta para ele). */
function transferOrigin(rentals: Rental[], debtId: string) {
  for (const r of rentals) {
    const credit = r.rentCredits.find((c) => c.debtId === debtId);
    if (credit) return { rental: r, credit };
  }
  return null;
}

export interface CustomerDebtInput {
  origin: string;
  description?: string | null;
  amount: number;
  incurredAt: string;
  startsAt: string;
  notes?: string | null;
  /** Só na criação: a manutenção/despesa nossa que o cliente vai ressarcir. */
  maintenanceId?: string | null;
  expenseId?: string | null;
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

    // O extrato (o mesmo do cliente) diz quanto de cada dia devido foi pago;
    // a parte de débito vem da linha do tempo de valores, em qualquer
    // periodicidade.
    const contributions: DebtContribution[] = [];
    const rentBalances: RentBalance[] = [];
    for (const rental of rentals) {
      const [charges, receipts] = await Promise.all([
        this.payments.listByRental(rental.id),
        this.receipts.listByRental(rental.id),
      ]);
      const statement = buildRentStatement({ rental, charges, receipts, today });
      // O saldo transferido para débito não é dinheiro que entrou: ele zera a
      // locação, mas não pode pagar a parte de débito das diárias (senão o
      // Sinistro baixaria com um pagamento que não existiu).
      const transfers = rental.rentCredits.some((c) => c.debtId);
      const paidDays = transfers
        ? buildRentStatement({
            rental: { ...rental, rentCredits: rental.rentCredits.filter((c) => !c.debtId) },
            charges,
            receipts,
            today,
          })?.days
        : statement?.days;
      if (paidDays) contributions.push(...rentDebtContributions(rental.id, paidDays));
      if (statement) {
        if (rental.status === "RETURNED" && statement.balance > CENT) {
          rentBalances.push({
            rentalId: rental.id,
            code: rental.code,
            endDate: rental.endDate,
            balance: statement.balance,
          });
        }
      }
    }

    const { standings, applied } = amortizeCustomerDebts({
      debts,
      payments,
      contributions,
    });
    const weeklyShare = rentals
      .filter((r) => r.status === "ACTIVE")
      .reduce((s, r) => s + weeklyDebtShare(segmentOn(r, today)), 0);

    return {
      standings: standings.map((s) => ({
        ...s,
        payments: payments.filter((p) => p.debtId === s.debt.id),
      })),
      totalBalance: Math.round(standings.reduce((s, d) => s + d.balance, 0) * 100) / 100,
      weeklyShare,
      applied,
      rentBalances,
      totalOwed:
        Math.round(
          (standings.reduce((s, d) => s + d.balance, 0) +
            rentBalances.reduce((s, r) => s + r.balance, 0)) *
            100,
        ) / 100,
      transferredFrom: Object.fromEntries(
        debts.flatMap((d) => {
          const origin = transferOrigin(rentals, d.id);
          return origin ? [[d.id, { rentalId: origin.rental.id, code: origin.rental.code }]] : [];
        }),
      ),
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
      maintenanceId: input.maintenanceId || null,
      expenseId: input.expenseId || null,
      createdByUserId,
    });
  }

  async update(id: string, input: CustomerDebtInput): Promise<CustomerDebt> {
    const debt = await this.repo.findById(id);
    if (!debt) throw new NotFoundError("CustomerDebt", id);
    const data = validate(input);
    const origin = transferOrigin(await this.rentals.listByCustomer(debt.customerId), id);
    if (origin && Math.abs(data.amount - debt.amount) > CENT) {
      throw new ValidationError(
        `Este débito é o saldo transferido da ${origin.rental.code}: o valor não muda. Para refazer, exclua o débito (o saldo volta para a locação) e transfira de novo.`,
      );
    }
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
    if (!debt) throw new NotFoundError("CustomerDebt", id);
    // Saldo transferido de uma locação: o desconto que o zerava sai junto e
    // o valor volta para a locação — nunca fica em dois lugares nem em nenhum.
    const origin = transferOrigin(await this.rentals.listByCustomer(debt.customerId), id);
    if (origin) {
      await this.rentals.setRentCredits(
        origin.rental.id,
        origin.rental.rentCredits.filter((c) => c.id !== origin.credit.id),
      );
    }
    await this.repo.delete(id);
    return debt;
  }

  /**
   * Transfere o aluguel em aberto de uma locação ENCERRADA para um débito do
   * cliente (acordo, ou abater pela diária de uma locação nova). Duas
   * escritas que são uma coisa só: cria o débito com o saldo do razão (o
   * servidor calcula, nunca quem chama a API) e lança na locação um desconto
   * do mesmo valor apontando para ele. Excluir o débito desfaz as duas.
   */
  async transferRentBalance(
    rentalId: string,
    input: { startsAt?: string | null; notes?: string | null },
    createdByUserId: string | null,
  ): Promise<CustomerDebt> {
    const rental = await this.rentals.findById(rentalId);
    if (!rental) throw new NotFoundError("Rental", rentalId);
    if (rental.status !== "RETURNED") {
      throw new ValidationError("Só dá para transferir o saldo de uma locação encerrada");
    }
    const [charges, receipts] = await Promise.all([
      this.payments.listByRental(rental.id),
      this.receipts.listByRental(rental.id),
    ]);
    const statement = buildRentStatement({
      rental,
      charges,
      receipts,
      today: todayCalendarInBrasilia(),
    });
    const amount = statement?.balance ?? 0;
    if (!(amount > CENT)) {
      throw new ValidationError("Esta locação não tem saldo de aluguel em aberto");
    }

    const today = todayISOInBrasilia();
    const startsAt = input.startsAt?.trim() || today;
    const endDay = (rental.endDate ?? new Date()).toISOString().slice(0, 10);
    const debt = await this.repo.create({
      customerId: rental.customer.id,
      ...validate({
        origin: "SETTLEMENT",
        description: `Saldo de aluguel da ${rental.code}`,
        amount,
        incurredAt: endDay,
        startsAt,
        notes: input.notes,
      }),
      createdByUserId,
    });
    try {
      await this.rentals.setRentCredits(
        rental.id,
        [
          ...rental.rentCredits,
          {
            id: randomUUID(),
            date: today,
            amount,
            reason: "Saldo transferido para débito do cliente",
            showInReport: true,
            debtId: debt.id,
          },
        ].sort((a, b) => a.date.localeCompare(b.date)),
      );
    } catch (err) {
      await this.repo.delete(debt.id); // sem o desconto, o débito duplicaria o saldo
      throw err;
    }
    return debt;
  }

  /** Pagamento direto (à vista, fora da diária). Pagar mais do que falta é barrado. */
  async addPayment(
    debtId: string,
    input: { amount: number; paidAt: string; notes?: string | null },
    createdByUserId: string | null,
  ): Promise<CustomerDebtPayment> {
    const debt = await this.repo.findById(debtId);
    if (!debt) throw new NotFoundError("CustomerDebt", debtId);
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
    if (!payment) throw new NotFoundError("CustomerDebtPayment", id);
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
