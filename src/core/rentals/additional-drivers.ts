import { randomUUID } from "node:crypto";
import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import { todayCalendarInBrasilia } from "../shared/date";
import { isCnhValid, type Customer } from "../customers/customer.entity";
import type { Payment } from "../payments/payment.entity";
import type { AdditionalDriver, Rental } from "./rental.entity";
import type { RentalRepository } from "./rental.repository";

/**
 * Condutores adicionais (decisões do dono, 04/12/2026):
 * - N por locação; cada um é um CLIENTE — pré-cadastro (Prospect) ou cliente de
 *   verdade, inclusive de outra locação (como dois clientes da Localiza que
 *   viram adicional um do outro).
 * - Condutor adicional = autorizado a conduzir E devedor solidário; assina o
 *   contrato junto.
 * - Não se remove (por enquanto, como na Localiza).
 * - Taxa única por inclusão (padrão R$ 50), cobrada UMA vez, na próxima cobrança
 *   de aluguel emitida, discriminada na descrição — semanal ou mensal, tanto faz.
 *   Fica fora do aluguel no razão (vai em `surchargeIncluded`).
 * - Para nós só importa a CNH válida (pontos/multas não entram).
 */
export const DEFAULT_ADDITIONAL_DRIVER_FEE = 50;

/** Locação que já acabou não recebe condutor. */
const CLOSED: ReadonlySet<Rental["status"]> = new Set(["RETURNED", "CANCELLED", "WITHDRAWN"]);

const round2 = (n: number) => Math.round(n * 100) / 100;
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (n: number) => brl.format(n).replace(/ /g, " ");

/** "Condutor adicional — JOÃO DA SILVA: R$ 50,00" — uma linha na descrição da cobrança. */
export function additionalDriverFeeLine(name: string, amount: number): string {
  return `Condutor adicional — ${name.trim().toUpperCase()}: ${money(amount)}`;
}

/** As taxas que ainda esperam uma cobrança de aluguel. */
export function pendingDriverFees(drivers: AdditionalDriver[]): AdditionalDriver[] {
  return drivers.filter((d) => d.feeStatus === "PENDING" && d.feeAmount > 0);
}

export interface AddAdditionalDriverInput {
  customerId: string;
  /** ISO date; padrão = hoje (Brasília) ou o início da locação, o que for depois. */
  startsAt?: string | null;
  /** Padrão R$ 50; 0 = sem taxa. */
  feeAmount?: number | null;
}

interface Deps {
  rentals: RentalRepository;
  findCustomer: (id: string) => Promise<Customer | null>;
  /** After an inclusion (e.g. rebuild the contract drafts). Best effort. */
  afterAdd?: (rentalId: string, userId: string | null) => Promise<unknown>;
  now?: () => Date;
}

/** Shown when the driver went in but the contract draft could not be redone. */
export const DRAFT_NOT_REBUILT_WARNING =
  "O condutor foi incluído, mas o rascunho do contrato desta locação não foi refeito. Abra o contrato e refaça o rascunho a partir do modelo antes de gerar: a revisão bloqueia o contrato sem o condutor.";

export interface AddDriverResult {
  rental: Rental;
  /** Set when the draft rebuild failed (the inclusion itself stands). */
  warning: string | null;
}

export class AdditionalDriverService {
  constructor(private readonly deps: Deps) {}

  private today(): string {
    return todayCalendarInBrasilia(this.deps.now?.() ?? new Date()).toISOString().slice(0, 10);
  }

  /** Valida sem gravar (usado pela prévia do Livrinho e pelo POST). */
  async check(rentalId: string, input: AddAdditionalDriverInput) {
    const rental = await this.deps.rentals.findById(rentalId);
    if (!rental) throw new NotFoundError("Locação", rentalId);
    if (CLOSED.has(rental.status)) {
      throw new ValidationError("Esta locação já acabou: não dá para incluir condutor adicional.");
    }
    const customer = await this.deps.findCustomer(input.customerId);
    if (!customer) throw new NotFoundError("Cliente", input.customerId);
    if (customer.id === rental.customer.id) {
      throw new ValidationError("O locatário já é o condutor principal desta locação.");
    }
    if (rental.additionalDrivers.some((d) => d.customerId === customer.id)) {
      throw new ConflictError(`${customer.name} já é condutor adicional desta locação.`);
    }
    if (!isCnhValid(customer)) {
      throw new ValidationError(
        `A CNH de ${customer.name} está vencida ou incompleta (número, emissão e validade). Corrija o cadastro antes de incluir.`,
      );
    }
    const start = rental.startDate.toISOString().slice(0, 10);
    const today = this.today();
    const startsAt = input.startsAt?.trim() || (today > start ? today : start);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startsAt) || Number.isNaN(Date.parse(startsAt))) {
      throw new ValidationError("Informe a data de início da inclusão (AAAA-MM-DD).");
    }
    const feeAmount = round2(input.feeAmount ?? DEFAULT_ADDITIONAL_DRIVER_FEE);
    if (!(feeAmount >= 0)) throw new ValidationError("A taxa não pode ser negativa.");
    return { rental, customer, startsAt, feeAmount };
  }

  async add(rentalId: string, input: AddAdditionalDriverInput, userId: string | null): Promise<AddDriverResult> {
    const { rental, customer, startsAt, feeAmount } = await this.check(rentalId, input);
    const driver: AdditionalDriver = {
      id: randomUUID(),
      customerId: customer.id,
      startsAt,
      feeAmount,
      feeStatus: feeAmount > 0 ? "PENDING" : "NONE",
      feePaymentId: null,
      feeAppliedAt: null,
      createdByUserId: userId,
      createdAt: (this.deps.now?.() ?? new Date()).toISOString(),
    };
    const saved = await this.deps.rentals.updateJsonFields(rental.id, (fresh) => {
      // Re-checked on the fresh row: the same person added twice at once.
      if (fresh.additionalDrivers.some((d) => d.customerId === customer.id)) {
        throw new ConflictError(`${customer.name} já é condutor adicional desta locação.`);
      }
      return { additionalDrivers: [...fresh.additionalDrivers, driver] };
    });
    // A draft opened before had no driver: rebuilt so it is not signed without.
    // A failure is not swallowed: the caller shows it, and the contract review
    // blocks a text that misses a driver (the safety net).
    let warning: string | null = null;
    try {
      await this.deps.afterAdd?.(rental.id, userId);
    } catch (error) {
      console.error("[additional-drivers] rebuild drafts failed", error);
      warning = DRAFT_NOT_REBUILT_WARNING;
    }
    return { rental: saved, warning };
  }

  /**
   * Dispensa a taxa ainda pendente de um condutor (ela não entra em cobrança
   * nenhuma). Só a pendente: a já cobrada se resolve na própria cobrança.
   */
  async waiveFee(rentalId: string, driverId: string, userId: string | null): Promise<AdditionalDriver> {
    const rental = await this.deps.rentals.findById(rentalId);
    if (!rental) throw new NotFoundError("Locação", rentalId);
    const driver = rental.additionalDrivers.find((d) => d.id === driverId);
    if (!driver) throw new NotFoundError("Condutor adicional", driverId);
    if (driver.feeStatus === "WAIVED") return driver;
    if (driver.feeStatus !== "PENDING") {
      throw new ValidationError(
        driver.feeStatus === "APPLIED"
          ? "A taxa deste condutor já entrou numa cobrança: ajuste ou dê desconto nessa cobrança."
          : "Este condutor não tem taxa a dispensar.",
      );
    }
    const waived: AdditionalDriver = {
      ...driver,
      feeStatus: "WAIVED",
      feeWaivedAt: (this.deps.now?.() ?? new Date()).toISOString(),
      feeWaivedByUserId: userId,
    };
    await this.deps.rentals.updateJsonFields(rental.id, (fresh) => ({
      additionalDrivers: fresh.additionalDrivers.map((d) =>
        d.id === driverId && d.feeStatus === "PENDING" ? waived : d,
      ),
    }));
    return waived;
  }

  /**
   * Uma cobrança de aluguel vai nascer: as taxas pendentes entram nela (somam no
   * valor, uma linha cada na descrição, e ficam fora do aluguel). `commit` marca
   * como cobradas depois que a cobrança existe.
   */
  async takeForNewRentCharge(rentalId: string): Promise<{
    amount: number;
    lines: string[];
    commit: (payment: Payment) => Promise<void>;
  } | null> {
    const rental = await this.deps.rentals.findById(rentalId);
    if (!rental) return null;
    const pending = pendingDriverFees(rental.additionalDrivers);
    if (pending.length === 0) return null;
    const lines: string[] = [];
    for (const d of pending) {
      const customer = await this.deps.findCustomer(d.customerId);
      lines.push(additionalDriverFeeLine(customer?.name ?? "condutor adicional", d.feeAmount));
    }
    const ids = new Set(pending.map((d) => d.id));
    return {
      amount: round2(pending.reduce((s, d) => s + d.feeAmount, 0)),
      lines,
      commit: async (payment) => {
        // Atomic on the fresh row: another inclusion may have come in between.
        const at = (this.deps.now?.() ?? new Date()).toISOString();
        await this.deps.rentals.updateJsonFields(rentalId, (fresh) => ({
          additionalDrivers: fresh.additionalDrivers.map((d) =>
            ids.has(d.id) ? { ...d, feeStatus: "APPLIED", feePaymentId: payment.id, feeAppliedAt: at } : d,
          ),
        }));
      },
    };
  }
}
