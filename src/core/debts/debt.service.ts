import { NotFoundError, ValidationError } from "../shared/errors";
import type { CustomerRepository } from "../customers/customer.repository";
import type { SupplierRepository } from "../suppliers/supplier.repository";
import type { UserRepository } from "../users/user.repository";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import { debtPaymentSchema, debtSchema, type DebtInput, type DebtPaymentInput } from "./debt.dto";
import { parseBoletoCode } from "../payments/boleto-code";
import { todayCalendarInBrasilia } from "../shared/date";
import { splitDebtPayment, type DebtPaymentSplit } from "./debt-payment-split";
import {
  debtBalance,
  debtInstallments,
  paymentAmortization,
  summarizeDebts,
  withBalance,
  type Debt,
  type DebtLenderType,
  type DebtPayment,
  type DebtWithBalance,
  type DebtsSummary,
} from "./debt.entity";
import type {
  DebtLenderData,
  DebtPaymentWithLender,
  DebtRepository,
} from "./debt.repository";

/**
 * Empréstimos TOMADOS pela empresa. Mede quanto a locadora já pegou, com quem,
 * quando, quanto já devolveu e quanto ainda falta — tudo local, sem gateway.
 *
 * O nome de cada credor é SEMPRE resolvido aqui a partir do cadastro (nunca vem
 * do formulário, que só manda o id): assim o snapshot é confiável e um id
 * inventado no cliente não cria uma dívida com nome livre. São N credores — um
 * casal, dois sócios — sem rateio: a obrigação é uma só.
 */
export class DebtService {
  constructor(
    private readonly repo: DebtRepository,
    private readonly customers: CustomerRepository,
    private readonly suppliers: SupplierRepository,
    private readonly users: UserRepository,
    private readonly vehicles: VehicleRepository,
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

  /** Dívidas atribuídas a um veículo — a seção na tela dele. */
  async listByVehicle(vehicleId: string): Promise<DebtWithBalance[]> {
    const debts = await this.repo.listByVehicle(vehicleId);
    return debts.map((debt) => withBalance(debt));
  }

  async getById(id: string): Promise<DebtWithBalance> {
    const debt = await this.repo.findById(id);
    if (!debt) throw new NotFoundError("Debt", id);
    return withBalance(debt);
  }

  async create(input: DebtInput, createdByUserId: string | null): Promise<Debt> {
    const data = debtSchema.parse(input);
    assertInstallmentsHaveStart(data.installments, data.dueDate);
    assertCostHasPlan(data.countsAsCost, data.dueDate);
    await this.assertVehicleExists(data.vehicleId);
    const lenders = await this.resolveLenders(data.lenders);
    return this.repo.create({
      lenders,
      kind: data.kind,
      vehicleId: data.vehicleId,
      countsAsCost: data.countsAsCost,
      principal: data.principal,
      interestPercent: data.interestPercent,
      interestPeriod: data.interestPeriod,
      interestMode: data.interestMode,
      interestBase: data.interestBase,
      borrowedAt: data.borrowedAt,
      dueDate: data.dueDate,
      installments: data.installments,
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
    assertInstallmentsHaveStart(data.installments, data.dueDate);
    assertCostHasPlan(data.countsAsCost, data.dueDate);
    await this.assertVehicleExists(data.vehicleId);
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
    const lenders = await this.resolveLenders(data.lenders);
    return this.repo.update(id, {
      lenders,
      kind: data.kind,
      vehicleId: data.vehicleId,
      countsAsCost: data.countsAsCost,
      principal: data.principal,
      interestPercent: data.interestPercent,
      interestPeriod: data.interestPeriod,
      interestMode: data.interestMode,
      interestBase: data.interestBase,
      borrowedAt: data.borrowedAt,
      dueDate: data.dueDate,
      installments: data.installments,
      notes: data.notes,
    });
  }

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 se não existe
    await this.repo.delete(id);
  }

  /**
   * A prévia de um pagamento (o diálogo mostra enquanto a pessoa digita) — a
   * MESMA conta do `addPayment`: a parte que foi multa/juros (o que passa da
   * parcela escolhida, quando ninguém digitou a multa), o que abate e o que
   * sobra. A tela só exibe.
   */
  async previewPayment(
    debtId: string,
    input: { amount: number; surcharge?: number | null; discount?: number | null; installment?: number | null },
    today: Date = todayCalendarInBrasilia(),
  ): Promise<
    DebtPaymentSplit & {
      installmentDue: number | null;
      outstanding: number;
      amortized: number;
      remaining: number;
      settles: boolean;
      exceeds: boolean;
    }
  > {
    const debt = await this.getById(debtId);
    const installmentDue = this.installmentDue(debt, input.installment ?? null, today);
    const amount = Number(input.amount) || 0;
    const split = splitDebtPayment({ amount, surcharge: input.surcharge, installmentDue });
    const amortized = paymentAmortization({ amount, surcharge: split.surcharge, discount: Number(input.discount) || 0 });
    const outstanding = debt.balance.outstanding;
    const remaining = Math.round((outstanding - amortized) * 100) / 100;
    return {
      ...split,
      installmentDue,
      outstanding,
      amortized,
      remaining: Math.max(0, remaining),
      settles: remaining <= 0.01,
      exceeds: amortized > outstanding + 0.01,
    };
  }

  /**
   * O que ainda falta na parcela N do plano (o valor sugerido no diálogo);
   * null quando não é parcela ("outro valor") ou ela já está paga.
   */
  private installmentDue(debt: DebtWithBalance, installment: number | null, today: Date): number | null {
    if (installment == null || !Number.isInteger(installment)) return null;
    const item = debtInstallments(debt, debt.balance, today).find((i) => i.number === installment);
    if (!item || item.status === "PAID") return null;
    return Math.max(0, Math.round((item.amount - item.paid) * 100) / 100);
  }

  /**
   * Registra um pagamento ao credor. Pagar mais do que se deve é erro de
   * digitação, não crédito — barramos dizendo quanto falta.
   *
   * `installment` = a parcela que está sendo paga; sem a multa digitada
   * (`surcharge` ausente), o que passar dela vira multa/juros — a regra mora
   * aqui, não na tela.
   */
  async addPayment(
    input: Omit<DebtPaymentInput, "surcharge"> & { surcharge?: number | null; installment?: number | null },
    createdByUserId: string | null,
  ): Promise<DebtPayment> {
    const { installment, surcharge: typedSurcharge, ...rest } = input;
    const current = await this.getById(rest.debtId);
    const { surcharge } = splitDebtPayment({
      amount: Number(rest.amount),
      surcharge: typedSurcharge,
      installmentDue: this.installmentDue(current, installment ?? null, todayCalendarInBrasilia()),
    });
    const data = debtPaymentSchema.parse({ ...rest, surcharge });
    const debt = current;
    if (debt.balance.settled) {
      throw new ValidationError("Esta dívida já está quitada.");
    }
    if (data.surcharge > data.amount) {
      throw new ValidationError(
        "A multa/juros não pode ser maior que o valor pago — ela é uma PARTE do que saiu.",
      );
    }
    // O teto é o ABATIMENTO, não o desembolso: pagar R$ 900 numa parcela de
    // R$ 876,20 é legítimo quando R$ 23,80 foram multa — o que não pode é
    // abater da dívida mais do que ela deve.
    // O boleto é a identidade do papel: colado de novo, é o MESMO boleto. Por
    // isso a busca é pelo código canônico (a linha digitável de 47 e o código
    // de barras de 44 são o mesmo documento escrito de dois jeitos) e atravessa
    // todas as dívidas — pago na dívida errada, segue pago.
    const boleto = data.barcode ? parseBoletoCode(data.barcode) : null;
    if (boleto) {
      const already = await this.repo.findPaymentByBarcode(boleto.barcode);
      if (already) {
        throw new ValidationError(
          `Este boleto já foi pago em ${brDate(already.paidAt)} (${brl(already.amount)}). Se foi mesmo pago duas vezes, apague o lançamento anterior antes de registrar outro.`,
        );
      }
    }

    const amortized = paymentAmortization(data);
    if (amortized > debt.balance.outstanding + 0.01) {
      throw new ValidationError(
        `Falta ${brl(debt.balance.outstanding)} para quitar — este lançamento abateria ${brl(amortized)}.`,
      );
    }
    return this.repo.addPayment({
      debtId: data.debtId,
      amount: data.amount,
      surcharge: data.surcharge,
      discount: data.discount,
      barcode: boleto?.barcode ?? null,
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

  /**
   * Apaga um pagamento lançado errado (a dívida volta a dever o valor).
   * Devolve a dívida afetada — quem chamou precisa dela para revalidar a tela.
   */
  async deletePayment(paymentId: string): Promise<{ debtId: string }> {
    const payment = await this.repo.findPaymentById(paymentId);
    if (!payment) throw new NotFoundError("DebtPayment", paymentId);
    await this.repo.deletePayment(paymentId);
    return { debtId: payment.debtId };
  }

  /** O veículo da atribuição tem que existir (o form só manda o id). */
  private async assertVehicleExists(vehicleId: string | null): Promise<void> {
    if (!vehicleId) return;
    const vehicle = await this.vehicles.findById(vehicleId);
    if (!vehicle) throw new NotFoundError("Vehicle", vehicleId);
  }

  /**
   * Resolve a lista de credores pelo cadastro, na ordem informada. Repetir o
   * mesmo credor é barrado (seria o mesmo nome duas vezes na dívida).
   */
  private async resolveLenders(
    raw: {
      type: DebtLenderType;
      customerId: string | null;
      supplierId: string | null;
      userId: string | null;
      name: string | null;
    }[],
  ): Promise<DebtLenderData[]> {
    const resolved: DebtLenderData[] = [];
    const seen = new Set<string>();

    for (const entry of raw) {
      const lender = await this.resolveLender(entry);
      // Mesma pessoa duas vezes: por id quando é da base, por nome quando é de
      // fora (minúsculas, porque "Fulano" e "fulano" são o mesmo credor).
      const key =
        lender.customerId ??
        lender.supplierId ??
        lender.userId ??
        `other:${lender.name.toLowerCase()}`;
      if (seen.has(key)) {
        throw new ValidationError(
          `${lender.name} está repetido na lista de credores`,
        );
      }
      seen.add(key);
      resolved.push(lender);
    }

    if (resolved.length === 0) {
      throw new ValidationError("Informe ao menos um credor");
    }
    return resolved;
  }

  private async resolveLender(raw: {
    type: DebtLenderType;
    customerId: string | null;
    supplierId: string | null;
    userId: string | null;
    name: string | null;
  }): Promise<DebtLenderData> {
    const empty = { customerId: null, supplierId: null, userId: null };

    if (raw.type === "CUSTOMER") {
      if (!raw.customerId) throw new ValidationError("Selecione o cliente");
      const customer = await this.customers.findById(raw.customerId);
      if (!customer) throw new NotFoundError("Customer", raw.customerId);
      return {
        ...empty,
        type: raw.type,
        customerId: customer.id,
        name: customer.name,
      };
    }
    if (raw.type === "SUPPLIER") {
      if (!raw.supplierId) throw new ValidationError("Selecione o fornecedor");
      const supplier = await this.suppliers.findById(raw.supplierId);
      if (!supplier) throw new NotFoundError("Supplier", raw.supplierId);
      return {
        ...empty,
        type: raw.type,
        supplierId: supplier.id,
        name: supplier.name,
      };
    }
    if (raw.type === "USER") {
      if (!raw.userId) throw new ValidationError("Selecione quem é da equipe");
      const user = await this.users.findById(raw.userId);
      if (!user) throw new NotFoundError("User", raw.userId);
      return { ...empty, type: raw.type, userId: user.id, name: user.name };
    }
    const name = raw.name?.trim();
    if (!name) throw new ValidationError("Informe o nome de quem emprestou");
    return { ...empty, type: raw.type, name };
  }
}

/** Parcelar sem data combinada não tem como virar plano: a 1ª parcela É ela. */
function assertInstallmentsHaveStart(
  installments: number,
  dueDate: Date | null,
): void {
  if (installments > 1 && !dueDate) {
    throw new ValidationError(
      "Informe a data combinada para pagar — é nela que cai a 1ª parcela.",
    );
  }
}

/**
 * Entrar na conta de custos exige saber QUANDO se paga: o valor mensal é o
 * total dividido pelo plano, e sem data combinada não existe plano — a dívida
 * entraria valendo zero por mês, mentindo para quem marcou a caixa.
 */
function assertCostHasPlan(countsAsCost: boolean, dueDate: Date | null): void {
  if (countsAsCost && !dueDate) {
    throw new ValidationError(
      "Para entrar no custo mensal, informe a data de pagamento (a 1ª parcela) — é ela que diz quando o dinheiro sai.",
    );
  }
}

/** Formata para a mensagem de erro (domínio não importa helper de UI). */
function brl(value: number): string {
  return `R$ ${value.toFixed(2).replace(".", ",")}`;
}

/** Data de calendário em pt-BR para a mensagem de erro. */
function brDate(date: Date): string {
  const d = date.toISOString().slice(0, 10).split("-");
  return `${d[2]}/${d[1]}/${d[0]}`;
}
