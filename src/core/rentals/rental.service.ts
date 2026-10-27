import { skippedWeekdaysToWaive } from "./rent-schedule";
import { NotFoundError, ValidationError } from "../shared/errors";
import type { EventBus } from "../ports/event-bus.port";
import type { Page } from "../shared/pagination";
import {
  changeRentalStatusSchema,
  createRentalSchema,
  listRentalsSchema,
  updateRentalSchema,
  type ChangeRentalStatusInput,
  type CreateRentalInput,
  type ListRentalsInput,
  type UpdateRentalInput,
} from "./rental.dto";
import { canTransition, type Rental } from "./rental.entity";
import type { ChargeChannel } from "../payments/payment.entity";
import type { RentalRepository } from "./rental.repository";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { VehicleStatus } from "../vehicles/vehicle.entity";

/** Human-friendly rental code, e.g. LOC-K3F8QX2A. */
function genRentalCode(): string {
  const stamp = Date.now().toString(36).toUpperCase().slice(-4);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `LOC-${stamp}${rand}`;
}

/** Rental use cases. Depends only on ports. */
export class RentalService {
  constructor(
    private readonly repo: RentalRepository,
    private readonly vehicles: VehicleRepository,
    private readonly events: EventBus,
    /** Locação ativa implica cliente efetivado (ver CustomerService.activate). */
    private readonly activateCustomer: (customerId: string) => Promise<void>,
  ) {}

  async create(input: CreateRentalInput): Promise<Rental> {
    const data = createRentalSchema.parse(input);

    const rental = await this.repo.create({
      ...data,
      code: genRentalCode(),
    });

    this.events.publish({
      type: "rental.created",
      payload: { id: rental.id, code: rental.code },
    });

    // A system (non-retroactive) rental that starts active takes the vehicle.
    if (rental.source === "SYSTEM" && rental.status === "ACTIVE") {
      await this.setVehicleStatus(rental.vehicle.id, "RENTED");
    }
    if (rental.status === "ACTIVE") {
      await this.activateCustomer(rental.customer.id);
    }

    return rental;
  }

  async update(id: string, input: UpdateRentalInput): Promise<Rental> {
    const data = updateRentalSchema.parse(input);
    await this.getById(id); // 404 if missing
    return this.repo.update(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.delete(id);
  }

  async getById(id: string): Promise<Rental> {
    const rental = await this.repo.findById(id);
    if (!rental) throw new NotFoundError("Rental", id);
    return rental;
  }

  /**
   * Turn rent auto-billing on/off. Only ACTIVE rentals can enable it.
   * `channel` ("asaas"/"manual") é a decisão confirmada ao ligar: por onde as
   * cobranças da série vão sair.
   */
  async setAutoBilling(
    id: string,
    enabled: boolean,
    channel?: ChargeChannel,
  ): Promise<Rental> {
    const rental = await this.getById(id); // 404 if missing
    if (enabled && rental.status !== "ACTIVE") {
      throw new ValidationError(
        "A cobrança automática só pode ser ativada em locações ativas",
      );
    }
    return this.repo.setAutoBilling(id, enabled, channel);
  }

  /**
   * Dias da semana em que a diária não cobra (ex.: domingo). Pular todos os
   * sete deixaria a série sem data nenhuma — isso é desligar a automação.
   */
  async setBillingSkipWeekdays(
    id: string,
    weekdays: number[],
    opts: { today: Date; reasonFor: (weekday: number) => string },
  ): Promise<Rental> {
    // Congela o passado com a regra ANTIGA antes de trocar: os domingos que já
    // foram seguem abonados mesmo que a casa volte a cobrar domingo.
    await this.waiveSkippedWeekdays(id, opts.today, opts.reasonFor);
    const days = [...new Set(weekdays)].sort((a, b) => a - b);
    if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      throw new ValidationError("Dia da semana inválido");
    }
    if (days.length === 7) {
      throw new ValidationError(
        "Ao menos um dia precisa ter cobrança — para parar de cobrar, desative a automação",
      );
    }
    return this.repo.setBillingSkipWeekdays(id, days);
  }

  /**
   * Transforma os dias da semana que não cobram (até `today`) em dias
   * abonados. Idempotente: só grava o que ainda não estava abonado.
   */
  async waiveSkippedWeekdays(
    id: string,
    today: Date,
    reasonFor: (weekday: number) => string,
  ): Promise<Rental> {
    const rental = await this.getById(id); // 404 if missing
    const extra = skippedWeekdaysToWaive(rental, today, reasonFor);
    if (!extra.length) return rental;
    const days = [...rental.billingWaivedDays, ...extra].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    return this.repo.setBillingWaivedDays(id, days);
  }

  /** ACTIVE na diária (candidatas a abonar os dias que não cobram). */
  listActiveDaily(): Promise<Rental[]> {
    return this.repo.listActiveDaily();
  }

  /** Abona um dia da diária (não é cobrado nem conta no saldo). */
  async addBillingWaivedDay(
    id: string,
    input: { date: string; reason?: string | null },
  ): Promise<Rental> {
    const rental = await this.getById(id); // 404 if missing
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
      Number.isNaN(Date.parse(input.date))
    ) {
      throw new ValidationError("Informe o dia a abonar");
    }
    if (rental.billingWaivedDays.some((d) => d.date === input.date)) {
      throw new ValidationError("Este dia já está abonado");
    }
    const reason = input.reason?.trim() || null;
    const days = [...rental.billingWaivedDays, { date: input.date, reason }].sort(
      (a, b) => a.date.localeCompare(b.date),
    );
    return this.repo.setBillingWaivedDays(id, days);
  }

  /** Desfaz o abono de um dia. */
  async removeBillingWaivedDay(id: string, date: string): Promise<Rental> {
    const rental = await this.getById(id); // 404 if missing
    // Dia da semana que a regra não cobra seria re-abonado na próxima rodada
    // do job — quem decide esse dia é a regra, não o abono.
    if (
      rental.ratePeriod === "DAILY" &&
      rental.billingSkipWeekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay())
    ) {
      throw new ValidationError(
        "Este dia da semana não cobra pela regra da locação — para cobrar, altere os dias sem cobrança",
      );
    }
    return this.repo.setBillingWaivedDays(
      id,
      rental.billingWaivedDays.filter((d) => d.date !== date),
    );
  }

  /**
   * De quando a conciliação da diária começa a contar. Vazio volta ao padrão
   * (a partir da 1ª cobrança de aluguel).
   */
  async setRentReconcileFrom(id: string, date: string | null): Promise<Rental> {
    await this.getById(id); // 404 if missing
    if (!date) return this.repo.setRentReconcileFrom(id, null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      throw new ValidationError("Data inválida");
    }
    return this.repo.setRentReconcileFrom(id, new Date(date));
  }

  /** ACTIVE rentals with auto-billing on (the daily job's candidates). */
  listAutoBillingActive(): Promise<Rental[]> {
    return this.repo.listAutoBillingActive();
  }

  byIds(ids: string[]): Promise<Rental[]> {
    return this.repo.findByIds(ids);
  }

  activeByVehicleIds(vehicleIds: string[]): Promise<Rental[]> {
    return this.repo.findActiveByVehicleIds(vehicleIds);
  }

  listByCustomer(customerId: string): Promise<Rental[]> {
    return this.repo.listByCustomer(customerId);
  }

  listActive(): Promise<Rental[]> {
    return this.repo.listActive();
  }

  listAllRentals(): Promise<Rental[]> {
    return this.repo.listAll();
  }

  async list(input: ListRentalsInput): Promise<Page<Rental>> {
    const filter = listRentalsSchema.parse(input);
    return this.repo.list(filter);
  }

  async changeStatus(
    id: string,
    input: ChangeRentalStatusInput,
  ): Promise<Rental> {
    const { status } = changeRentalStatusSchema.parse(input);
    const rental = await this.getById(id);

    if (!canTransition(rental.status, status)) {
      throw new ValidationError(
        `Não é possível mudar o status de ${rental.status} para ${status}`,
      );
    }

    const updated = await this.repo.updateStatus(id, status);

    this.events.publish({
      type: "rental.status_changed",
      payload: { id: updated.id, code: updated.code, status: updated.status },
    });

    if (status === "ACTIVE") {
      await this.activateCustomer(updated.customer.id);
    }

    // Keep the vehicle in sync for system (non-retroactive) rentals only.
    if (updated.source === "SYSTEM") {
      if (status === "ACTIVE") {
        await this.setVehicleStatus(updated.vehicle.id, "RENTED");
      } else if (
        status === "RETURNED" ||
        status === "CANCELLED" ||
        status === "WITHDRAWN"
      ) {
        await this.setVehicleStatus(updated.vehicle.id, "AVAILABLE");
      }
    }

    return updated;
  }

  /** Side-effect: move a vehicle's status and broadcast it in real time. */
  private async setVehicleStatus(
    vehicleId: string,
    status: VehicleStatus,
  ): Promise<void> {
    const vehicle = await this.vehicles.updateStatus(vehicleId, status);
    this.events.publish({
      type: "vehicle.status_changed",
      payload: {
        id: vehicle.id,
        plate: vehicle.plate,
        status: vehicle.status,
      },
    });
  }
}
