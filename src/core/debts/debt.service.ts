import { NotFoundError, ValidationError } from "../shared/errors";
import type { CustomerRepository } from "../customers/customer.repository";
import type { SupplierRepository } from "../suppliers/supplier.repository";
import type { UserRepository } from "../users/user.repository";
import { debtPaymentSchema, debtSchema, type DebtInput, type DebtPaymentInput } from "./debt.dto";
import {
  debtBalance,
  summarizeDebts,
  withBalance,
  type Debt,
  type DebtLenderType,
  type DebtPayment,
  type DebtWithBalance,
  type DebtsSummary,
} from "./debt.entity";
import type {
  DebtPaymentWithLender,
  DebtRepository,
} from "./debt.repository";

/** O credor resolvido: qual elo preencher e o nome que vira snapshot. */
interface ResolvedLender {
  lenderCustomerId: string | null;
  lenderSupplierId: string | null;
  lenderUserId: string | null;
  lenderName: string;
}

/**
 * Empréstimos TOMADOS pela empresa. Mede quanto a locadora já pegou, com quem,
 * quando, quanto já devolveu e quanto ainda falta — tudo local, sem gateway.
 *
 * O nome do credor é SEMPRE resolvido aqui a partir do cadastro (nunca vem do
 * formulário, que só manda o id): assim o snapshot é confiável e um id inventado
 * no cliente não cria uma dívida com nome livre.
 */
export class DebtService {
  constructor(
    private readonly repo: DebtRepository,
    private readonly customers: CustomerRepository,
    private readonly suppliers: SupplierRepository,
    private readonly users: UserRepository,
  ) {}

  async list(): Promise<DebtWithBalance[]> {
    const debts = await this.repo.list();
    // `map(withBalance)` passaria o índice como data de referência.
    return debts.map((debt) => withBalance(debt));
  }

  /** Lista + totais numa passada só (as duas coisas que a tela mostra junto). */
  async listWithSummary(): Promise<{
    debts: DebtWithBalance[];
    summary: DebtsSummary;
  }> {
    const debts = await this.list();
    return { debts, summary: summarizeDebts(debts) };
  }

  async getById(id: string): Promise<DebtWithBalance> {
    const debt = await this.repo.findById(id);
    if (!debt) throw new NotFoundError("Debt", id);
    return withBalance(debt);
  }

  async create(input: DebtInput, createdByUserId: string | null): Promise<Debt> {
    const data = debtSchema.parse(input);
    const lender = await this.resolveLender(data.lenderType, {
      lenderCustomerId: data.lenderCustomerId,
      lenderSupplierId: data.lenderSupplierId,
      lenderUserId: data.lenderUserId,
      lenderName: data.lenderName,
    });
    return this.repo.create({
      lenderType: data.lenderType,
      ...lender,
      principal: data.principal,
      interestPercent: data.interestPercent,
      interestPeriod: data.interestPeriod,
      borrowedAt: data.borrowedAt,
      dueDate: data.dueDate,
      notes: data.notes,
      createdByUserId,
    });
  }

  /**
   * Edita o empréstimo, credor inclusive (lançar no nome errado acontece, e a
   * dívida é a mesma — os pagamentos já feitos continuam valendo). O credor é
   * resolvido do cadastro aqui, como na criação: o form só manda o id.
   */
  async update(id: string, input: DebtInput): Promise<Debt> {
    const data = debtSchema.parse(input);
    const current = await this.getById(id);
    // Baixar o valor abaixo do que já foi pago deixaria a dívida com saldo
    // negativo — o staff teria que apagar um pagamento antes. A conta é a MESMA
    // do saldo (juros ao mês inclusos), simulada com os valores novos.
    const { total } = debtBalance({ ...data, payments: current.payments });
    if (total + 0.01 < current.balance.paid) {
      throw new ValidationError(
        `Já foram pagos ${brl(current.balance.paid)} desta dívida — o total não pode ficar abaixo disso.`,
      );
    }
    const lender = await this.resolveLender(data.lenderType, {
      lenderCustomerId: data.lenderCustomerId,
      lenderSupplierId: data.lenderSupplierId,
      lenderUserId: data.lenderUserId,
      lenderName: data.lenderName,
    });
    return this.repo.update(id, {
      lenderType: data.lenderType,
      ...lender,
      principal: data.principal,
      interestPercent: data.interestPercent,
      interestPeriod: data.interestPeriod,
      borrowedAt: data.borrowedAt,
      dueDate: data.dueDate,
      notes: data.notes,
    });
  }

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 se não existe
    await this.repo.delete(id);
  }

  /**
   * Registra um pagamento ao credor. Pagar mais do que se deve é erro de
   * digitação, não crédito — barramos dizendo quanto falta.
   */
  async addPayment(
    input: DebtPaymentInput,
    createdByUserId: string | null,
  ): Promise<DebtPayment> {
    const data = debtPaymentSchema.parse(input);
    const debt = await this.getById(data.debtId);
    if (debt.balance.settled) {
      throw new ValidationError("Esta dívida já está quitada.");
    }
    if (data.amount > debt.balance.outstanding + 0.01) {
      throw new ValidationError(
        `Falta ${brl(debt.balance.outstanding)} para quitar — informe no máximo esse valor.`,
      );
    }
    return this.repo.addPayment({
      debtId: data.debtId,
      amount: data.amount,
      paidAt: data.paidAt,
      notes: data.notes,
      createdByUserId,
    });
  }

  byIds(ids: string[]): Promise<Debt[]> {
    return this.repo.byIds(ids);
  }

  paymentsByIds(ids: string[]): Promise<DebtPaymentWithLender[]> {
    return this.repo.paymentsByIds(ids);
  }

  /** Apaga um pagamento lançado errado (a dívida volta a dever o valor). */
  async deletePayment(paymentId: string): Promise<void> {
    const payment = await this.repo.findPaymentById(paymentId);
    if (!payment) throw new NotFoundError("DebtPayment", paymentId);
    await this.repo.deletePayment(paymentId);
  }

  private async resolveLender(
    lenderType: DebtLenderType,
    raw: {
      lenderCustomerId: string | null;
      lenderSupplierId: string | null;
      lenderUserId: string | null;
      lenderName: string | null;
    },
  ): Promise<ResolvedLender> {
    const empty: ResolvedLender = {
      lenderCustomerId: null,
      lenderSupplierId: null,
      lenderUserId: null,
      lenderName: "",
    };

    if (lenderType === "CUSTOMER") {
      if (!raw.lenderCustomerId) throw new ValidationError("Selecione o cliente");
      const customer = await this.customers.findById(raw.lenderCustomerId);
      if (!customer) throw new NotFoundError("Customer", raw.lenderCustomerId);
      return { ...empty, lenderCustomerId: customer.id, lenderName: customer.name };
    }
    if (lenderType === "SUPPLIER") {
      if (!raw.lenderSupplierId) throw new ValidationError("Selecione o fornecedor");
      const supplier = await this.suppliers.findById(raw.lenderSupplierId);
      if (!supplier) throw new NotFoundError("Supplier", raw.lenderSupplierId);
      return { ...empty, lenderSupplierId: supplier.id, lenderName: supplier.name };
    }
    if (lenderType === "USER") {
      if (!raw.lenderUserId) throw new ValidationError("Selecione quem é da equipe");
      const user = await this.users.findById(raw.lenderUserId);
      if (!user) throw new NotFoundError("User", raw.lenderUserId);
      return { ...empty, lenderUserId: user.id, lenderName: user.name };
    }
    const name = raw.lenderName?.trim();
    if (!name) throw new ValidationError("Informe o nome de quem emprestou");
    return { ...empty, lenderName: name };
  }
}

/** Formata para a mensagem de erro (domínio não importa helper de UI). */
function brl(value: number): string {
  return `R$ ${value.toFixed(2).replace(".", ",")}`;
}
