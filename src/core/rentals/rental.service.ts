import { todayCalendarInBrasilia } from "../shared/date";
import { withoutStaleRestarts } from "./first-charge-proration";
import { randomUUID } from "node:crypto";
import {
  debtProportion,
  rateSegmentsOf,
  type RateSegment,
} from "./rate-segments";
import { RATE_PERIODS, type RatePeriod } from "../vehicles/vehicle.entity";
import { todayISOInBrasilia } from "../shared/date";
import { skippedWeekdaysToWaive } from "./rent-schedule";
import type { FirstChargeProration } from "./first-charge-proration";
import type { DueChangePlan } from "./due-change";
import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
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
import {
  type RentCredit,
  canTransition,
  MAINTENANCE_RULES,
  type MaintenanceRule,
  type Rental,
  RENTAL_TERMINATION_REASONS,
  type RentalTerminationReason,
  type PendingFirstCharge,
} from "./rental.entity";
import type { ChargeChannel } from "../payments/payment.entity";
import type { RentalRepository } from "./rental.repository";
import type { RentalStatus } from "./rental.entity";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { VehicleStatus } from "../vehicles/vehicle.entity";
import {
  OPEN_RENTAL_STATUSES,
  RENTAL_DRIVEN_VEHICLE_STATUSES,
  vehicleStatusForRental,
} from "./rental-vehicle-status";

/** Human-friendly rental code, e.g. LOC-K3F8QX2A. */
function genRentalCode(): string {
  const stamp = Date.now().toString(36).toUpperCase().slice(-4);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `LOC-${stamp}${rand}`;
}

/** Rental use cases. Depends only on ports. */

function isRatePeriod(value: string): value is RatePeriod {
  return (RATE_PERIODS as readonly string[]).includes(value);
}

export class RentalService {
  constructor(
    private readonly repo: RentalRepository,
    private readonly vehicles: VehicleRepository,
    private readonly events: EventBus,
    /** Locação ativa implica cliente efetivado (ver CustomerService.activate). */
    private readonly activateCustomer: (customerId: string) => Promise<void>,
    /** Whether any money already came in for the rental (a charge paid, a pix registered). */
    private readonly hasPayment: (rentalId: string) => Promise<boolean> = async () => false,
  ) {}

  /**
   * Puts the rental's vehicle in the status the rental implies (em
   * contratação / reservado / alugado / disponível, `vehicleStatusForRental`).
   * Only system rentals move the vehicle, and only between those four —
   * a vehicle in maintenance or inactive is left alone. Freeing a vehicle
   * still held by another open rental follows that one instead.
   */
  async syncVehicle(rentalOrId: string | Rental): Promise<void> {
    const rental = typeof rentalOrId === "string" ? await this.repo.findById(rentalOrId) : rentalOrId;
    if (!rental || rental.source !== "SYSTEM") return;
    let target = vehicleStatusForRental(rental.status, await this.hasPayment(rental.id));
    if (target === null) return;
    if (target === "AVAILABLE") {
      const [other] = await this.repo.findOpenByVehicle(rental.vehicle.id, OPEN_RENTAL_STATUSES, rental.id);
      if (other) target = vehicleStatusForRental(other.status, await this.hasPayment(other.id)) ?? target;
    }
    const vehicle = await this.vehicles.findById(rental.vehicle.id);
    if (!vehicle || vehicle.status === target) return;
    if (!RENTAL_DRIVEN_VEHICLE_STATUSES.includes(vehicle.status)) return;
    await this.setVehicleStatus(vehicle.id, target);
  }

  /**
   * The status a vehicle's open (system) rental implies, or null when no open
   * rental holds it. Used when the vehicle leaves maintenance: it goes back to
   * what its rental says (alugado/reservado…), not blindly to "disponível".
   */
  async statusHeldByRental(vehicleId: string): Promise<VehicleStatus | null> {
    const [open] = await this.repo.findOpenByVehicle(vehicleId, OPEN_RENTAL_STATUSES);
    if (!open) return null;
    return vehicleStatusForRental(open.status, await this.hasPayment(open.id));
  }

  /**
   * Re-syncs the vehicle of every open system rental (the daily job): a sync
   * fired by a payment event that failed heals here. Returns how many failed.
   */
  async resyncOpenRentalVehicles(): Promise<number> {
    let failed = 0;
    for (const rental of await this.repo.listOpenSystem(OPEN_RENTAL_STATUSES)) {
      try {
        await this.syncVehicle(rental);
      } catch (error) {
        failed++;
        console.error(`[rentals] sync vehicle ${rental.code}:`, error);
      }
    }
    return failed;
  }

  /** A vehicle left by a rental: free, or in the status of another rental that still holds it. */
  private async releaseVehicle(vehicleId: string, exceptRentalId: string): Promise<void> {
    const [other] = await this.repo.findOpenByVehicle(vehicleId, OPEN_RENTAL_STATUSES, exceptRentalId);
    if (other) return this.syncVehicle(other);
    const vehicle = await this.vehicles.findById(vehicleId);
    if (vehicle && vehicle.status !== "AVAILABLE" && RENTAL_DRIVEN_VEHICLE_STATUSES.includes(vehicle.status)) {
      await this.setVehicleStatus(vehicleId, "AVAILABLE");
    }
  }

  /** A vehicle can't be in two open rentals (the second would rent a motorcycle already promised). */
  private async assertVehicleFree(vehicleId: string, status: RentalStatus, source: string, exceptId?: string) {
    if (source !== "SYSTEM" || !OPEN_RENTAL_STATUSES.includes(status)) return;
    const [other] = await this.repo.findOpenByVehicle(vehicleId, OPEN_RENTAL_STATUSES, exceptId);
    if (other) {
      throw new ConflictError(
        `Este veículo já está na locação ${other.code} (${other.customer.name}), que ainda não terminou.`,
        { vehicleId: "Veículo já está em outra locação em andamento" },
      );
    }
  }

  async create(input: CreateRentalInput): Promise<Rental> {
    const data = createRentalSchema.parse(input);
    await this.assertVehicleFree(data.vehicleId, data.status, data.source);

    const rental = await this.repo.create({
      ...data,
      code: genRentalCode(),
    });

    this.events.publish({
      type: "rental.created",
      payload: { id: rental.id, code: rental.code },
    });

    // A system (non-retroactive) rental moves its vehicle (em contratação → alugado).
    await this.syncVehicle(rental);
    if (rental.status === "ACTIVE") {
      await this.activateCustomer(rental.customer.id);
    }

    return rental;
  }

  async update(id: string, input: UpdateRentalInput): Promise<Rental> {
    const data = updateRentalSchema.parse(input);
    const before = await this.getById(id); // 404 if missing
    const vehicleChanged = data.vehicleId !== before.vehicle.id;
    if (vehicleChanged) {
      await this.assertVehicleFree(data.vehicleId, before.status, before.source, id);
    }
    const updated = await this.repo.update(id, data);
    if (vehicleChanged) {
      // The old vehicle is free (unless another rental holds it); the new one follows this rental.
      await this.releaseVehicle(before.vehicle.id, id);
      await this.syncVehicle(updated);
    }

    // A linha do tempo de valores nunca é reescrita pelo form: o valor novo
    // vale A PARTIR DE HOJE (trecho novo, ou o de hoje corrigido) e só o 1º
    // trecho acompanha uma correção da data de início. Compara com o que o
    // form mandou (o `rate` da entidade é derivado dos trechos).
    const today = todayISOInBrasilia();
    const beforeStartKey = before.startDate.toISOString().slice(0, 10);
    const rateChanged = data.rate !== before.rate || data.ratePeriod !== before.ratePeriod;
    return this.mutateSegments(id, (fresh) => {
      const segments = rateSegmentsOf(fresh);
      const startKey = fresh.startDate.toISOString().slice(0, 10);
      let next = segments;
      if (segments[0].from === beforeStartKey) {
        next = [{ ...segments[0], from: startKey }, ...segments.slice(1)];
      }
      if (rateChanged) {
        const last = next[next.length - 1];
        const changed = { ...last, rate: data.rate, ratePeriod: data.ratePeriod };
        next =
          last.from >= today
            ? [...next.slice(0, -1), changed]
            : [...next, { ...changed, from: today }];
      }
      return JSON.stringify(next) === JSON.stringify(segments) ? null : next;
    });
  }

  /**
   * Novo valor a partir de uma data (diária e/ou parte para débito). Só se
   * acrescenta trecho DEPOIS do último — o histórico não se reescreve por
   * aqui. Data no passado vale (a tela avisa o que é recalculado).
   */
  async addRateSegment(
    id: string,
    input: {
      from: string;
      rate: number;
      ratePeriod: string;
      debtShare: number;
      debtSharePeriod: string;
    },
  ): Promise<Rental> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.from) || Number.isNaN(Date.parse(input.from))) {
      throw new ValidationError("Informe a partir de quando vale");
    }
    if (!(input.rate > 0)) throw new ValidationError("Informe o valor");
    if (!isRatePeriod(input.ratePeriod)) {
      throw new ValidationError("Escolha a periodicidade do valor");
    }
    const share = input.debtShare || 0;
    const sharePeriod = isRatePeriod(input.debtSharePeriod)
      ? input.debtSharePeriod
      : input.ratePeriod;
    const segment: RateSegment = {
      from: input.from,
      rate: input.rate,
      ratePeriod: input.ratePeriod,
      debtShare: share,
      debtSharePeriod: sharePeriod,
    };
    if (share < 0 || (share > 0 && debtProportion(segment) >= 1)) {
      throw new ValidationError("A parte do débito precisa ser menor que o valor");
    }
    return this.mutateSegments(id, (rental) => {
      const segments = rateSegmentsOf(rental);
      if (input.from <= segments[segments.length - 1].from) {
        throw new ValidationError(
          "A data precisa ser depois do último valor — para corrigir o último, desfaça-o antes",
        );
      }
      return [...segments, segment];
    });
  }

  /**
   * Troca de vencimento (dia e/ou ciclo): acrescenta o trecho que começa o
   * ciclo novo, calculado por `dueChangePlan` — que já garante que nada do
   * que foi cobrado ou fechado se mexe.
   */
  async changeDue(id: string, plan: DueChangePlan): Promise<Rental> {
    return this.mutateSegments(id, (rental) => {
      const segments = rateSegmentsOf(rental);
      if (plan.from <= segments[segments.length - 1].from) {
        throw new ValidationError("A locação mudou: confira a prévia de novo");
      }
      return [...segments, plan.segment];
    });
  }

  /**
   * Fim do contrato estendido depois de cortar uma cobrança: o ciclo novo
   * começa no dia seguinte ao fim velho (`renewalRestartSegment`). Só
   * acrescenta no fim da linha do tempo; se já houver trecho depois, nada.
   */
  async restartCycleAfterEnd(id: string, segment: RateSegment): Promise<Rental> {
    return this.mutateSegments(id, (rental) => {
      const segments = rateSegmentsOf(rental);
      return segment.from > segments[segments.length - 1].from ? [...segments, segment] : null;
    });
  }

  /** Removes the leftover cycle cuts of an earlier enable (only called with no rent charge). */
  async clearStaleRestarts(id: string): Promise<Rental> {
    return this.mutateSegments(id, (rental) =>
      rateSegmentsOf(rental).some((s) => s.restart) ? rateSegmentsOf(withoutStaleRestarts(rental)) : null,
    );
  }

  /**
   * 1ª cobrança proporcional: grava o corte (ciclo novo no dia seguinte ao
   * vencimento) e, se ninguém definiu, a conta passa a contar do início da
   * locação — assim o extrato vê o mesmo pedaço que foi cobrado.
   */
  async applyFirstChargeProration(
    id: string,
    proration: FirstChargeProration,
    opts: { fresh?: boolean } = {},
  ): Promise<Rental> {
    let updated = await this.mutateSegments(id, (loaded) => {
      // No rent charge yet: leftover cuts from an earlier enable are replaced.
      const rental = opts.fresh ? withoutStaleRestarts(loaded) : loaded;
      const segments = rateSegmentsOf(rental);
      if (segments[segments.length - 1].from < proration.segment.from) return [...segments, proration.segment];
      return null;
    });
    if (!updated.rentReconcileFrom) {
      updated = await this.repo.setRentReconcileFrom(id, new Date(proration.from));
    }
    return updated;
  }

  /** Desfaz o último trecho (lançado errado). O primeiro não se desfaz. */
  async removeLastRateSegment(id: string): Promise<Rental> {
    return this.mutateSegments(id, (rental) => {
      const segments = rateSegmentsOf(rental);
      if (segments.length < 2) {
        throw new ValidationError("O valor inicial não pode ser desfeito");
      }
      return segments.slice(0, -1);
    });
  }

  /**
   * The day a value segment scheduled for the future starts, the stored copy
   * of the current rate/period (for SQL readers and the Asaas notification
   * templates) catches up — the segments themselves are never rewritten here
   * (that used to be done with a stale snapshot). The domain already derives
   * the current value on read.
   */
  async refreshStoredRate(rental: Rental): Promise<void> {
    const changed = await this.repo.refreshStoredCurrentRate(rental.id);
    if (changed) {
      this.events.publish({
        type: "rental.period_changed",
        payload: { id: rental.id, code: rental.code, ratePeriod: changed.ratePeriod },
      });
    }
  }

  async delete(id: string): Promise<void> {
    const rental = await this.getById(id); // 404 if missing
    await this.repo.delete(id);
    // The vehicle it held is free again (or follows another open rental).
    if (rental.source === "SYSTEM") await this.releaseVehicle(rental.vehicle.id, id);
  }

  /**
   * Changes the value timeline atomically (optimistic version, re-read and
   * re-applied on a concurrent write — `next` must be a pure function of the
   * rental it gets). When the periodicity in force today changes
   * (weekly → monthly…), says so — the customer's Asaas notifications follow
   * the periodicity (notification templates).
   */
  private async mutateSegments(
    id: string,
    next: (rental: Rental) => RateSegment[] | null,
  ): Promise<Rental> {
    let periodBefore: RatePeriod | null = null;
    const saved = await this.repo.updateJsonFields(id, (rental) => {
      periodBefore = rental.ratePeriod;
      const segments = next(rental);
      return segments ? { rateSegments: segments } : null;
    });
    if (periodBefore && saved.ratePeriod !== periodBefore) {
      this.events.publish({
        type: "rental.period_changed",
        payload: { id: saved.id, code: saved.code, ratePeriod: saved.ratePeriod },
      });
    }
    return saved;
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
    pendingFirstCharge: PendingFirstCharge | null = null,
  ): Promise<Rental> {
    const rental = await this.getById(id); // 404 if missing
    if (enabled && rental.status !== "ACTIVE") {
      throw new ValidationError(
        "A cobrança automática só pode ser ativada em locações ativas",
      );
    }
    return this.repo.setAutoBilling(id, enabled, channel, enabled ? pendingFirstCharge : null);
  }

  clearPendingFirstCharge(id: string): Promise<void> {
    return this.repo.clearPendingFirstCharge(id);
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
    return this.repo.updateJsonFields(id, (rental) => {
      const extra = skippedWeekdaysToWaive(rental, today, reasonFor);
      if (!extra.length) return null;
      return {
        billingWaivedDays: [...rental.billingWaivedDays, ...extra].sort((a, b) => a.date.localeCompare(b.date)),
      };
    });
  }

  /**
   * Abona um dia (não é cobrado nem conta no saldo). Na diária some a diária;
   * no semanal/mensal some a fração do dia (valor ÷ dias do ciclo).
   */
  async addBillingWaivedDay(
    id: string,
    input: { date: string; reason?: string | null; showInReport?: boolean },
  ): Promise<Rental> {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
      Number.isNaN(Date.parse(input.date))
    ) {
      throw new ValidationError("Informe o dia a abonar");
    }
    const reason = input.reason?.trim() || null;
    return this.repo.updateJsonFields(id, (rental) => {
      if (rental.billingWaivedDays.some((d) => d.date === input.date)) {
        throw new ValidationError("Este dia já está abonado");
      }
      return {
        billingWaivedDays: [
          ...rental.billingWaivedDays,
          { date: input.date, reason, showInReport: input.showInReport === true },
        ].sort((a, b) => a.date.localeCompare(b.date)),
      };
    });
  }

  /** Desconto em dinheiro no aluguel (conta como pagamento). */
  async addRentCredit(
    id: string,
    input: { date: string; amount: number; reason?: string | null; showInReport?: boolean },
  ): Promise<{ rental: Rental; credit: RentCredit }> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date))) {
      throw new ValidationError("Informe o dia do desconto");
    }
    if (!(input.amount > 0)) throw new ValidationError("Informe o valor do desconto");
    const credit: RentCredit = {
      id: randomUUID(),
      date: input.date,
      amount: Math.round(input.amount * 100) / 100,
      reason: input.reason?.trim() || null,
      showInReport: input.showInReport === true,
    };
    const rental = await this.repo.updateJsonFields(id, (current) => ({
      rentCredits: [...current.rentCredits, credit].sort((a, b) => a.date.localeCompare(b.date)),
    }));
    // The id created here — callers never have to find it by diffing.
    return { rental, credit };
  }

  /** Desfaz um desconto (lançado errado). */
  async removeRentCredit(id: string, creditId: string): Promise<Rental> {
    return this.repo.updateJsonFields(id, (rental) => {
      if (rental.rentCredits.some((c) => c.id === creditId && c.debtId)) {
        throw new ValidationError(
          "Este desconto é o saldo transferido para um débito do cliente. Para desfazer, exclua o débito na ficha do cliente.",
        );
      }
      return { rentCredits: rental.rentCredits.filter((c) => c.id !== creditId) };
    });
  }

  /** Desfaz o abono de um dia. */
  async removeBillingWaivedDay(id: string, date: string): Promise<Rental> {
    return this.repo.updateJsonFields(id, (rental) => {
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
      return { billingWaivedDays: rental.billingWaivedDays.filter((d) => d.date !== date) };
    });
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

    if (rental.status === "DRAFT") {
      await this.assertVehicleFree(rental.vehicle.id, status, rental.source, rental.id);
    }
    let updated = await this.repo.updateStatus(id, status);
    // Activated without "Registrar retirada" (an older screen, the assistant):
    // the handover is today, so the rent never counts from an empty date.
    if (status === "ACTIVE" && !updated.handoverAt) {
      updated = await this.repo.setHandover(id, {
        handoverAt: todayCalendarInBrasilia(),
        handoverByUserId: null,
        handoverInspectionId: null,
        handoverWithoutInspection: null,
      });
    }

    this.events.publish({
      type: "rental.status_changed",
      payload: { id: updated.id, code: updated.code, status: updated.status },
    });

    if (status === "ACTIVE") {
      await this.activateCustomer(updated.customer.id);
    }

    // Keep the vehicle in sync for system (non-retroactive) rentals only.
    await this.syncVehicle(updated);

    return updated;
  }

  /**
   * Who pays what in the upkeep (05/12/2026): COMPANY | CUSTOMER_OIL.
   * `reimbursementAllowed` ("Pode pedir reembolso", 28/12/2026) only weighs on
   * CUSTOMER_OIL: omitted = stays as it is; COMPANY clears it, so coming back
   * to CUSTOMER_OIL starts with it off.
   */
  async setMaintenanceRule(id: string, rule: MaintenanceRule, reimbursementAllowed?: boolean): Promise<Rental> {
    if (!(MAINTENANCE_RULES as readonly string[]).includes(rule)) {
      throw new ValidationError("Regra de manutenção inválida", { rule: "Escolha uma das regras" });
    }
    const current = await this.getById(id);
    const allowed = rule === "CUSTOMER_OIL" && (reimbursementAllowed ?? current.reimbursementAllowed);
    return this.repo.setMaintenanceRule(id, rule, allowed);
  }

  /** Caução on automatic: the job emits the next parcels (needs a caução). */
  async setCautionAutoBilling(id: string, enabled: boolean): Promise<Rental> {
    const rental = await this.getById(id);
    if (enabled && !rental.cautionType) {
      throw new ValidationError("Esta locação não tem caução configurada");
    }
    return this.repo.setCautionAutoBilling(id, enabled);
  }

  listCautionAutoBilling(): Promise<Rental[]> {
    return this.repo.listCautionAutoBilling();
  }

  /**
   * "Registrar retirada": the customer picked the vehicle up on `date` (calendar
   * day, not in the future). Rent counts from it. Records who and the exit
   * inspection (`inspectionId`, resolved by the caller; null = registered
   * without one — kept for the record, never shown to the agent). A rental not
   * active yet becomes ACTIVE (vehicle "Alugado"); an active one just has the
   * date corrected.
   */
  async registerHandover(
    id: string,
    input: { date: string; byUserId: string | null; inspectionId: string | null; today: Date },
  ): Promise<Rental> {
    const rental = await this.getById(id);
    const field = (name: string, message: string) =>
      new ValidationError(message, { [name]: message });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
      throw field("date", "Informe a data da retirada");
    }
    const date = new Date(`${input.date}T00:00:00.000Z`);
    if (date > input.today) throw field("date", "A retirada não pode ser no futuro");
    if (rental.status !== "ACTIVE" && (rental.status === "DRAFT" || !canTransition(rental.status, "ACTIVE"))) {
      throw new ConflictError(
        rental.status === "DRAFT"
          ? "Tire a locação do rascunho antes de registrar a retirada"
          : "Esta locação já terminou: a retirada não muda mais",
      );
    }
    await this.repo.setHandover(id, {
      handoverAt: date,
      handoverByUserId: input.byUserId,
      handoverInspectionId: input.inspectionId,
      handoverWithoutInspection: input.inspectionId == null,
    });
    if (rental.status !== "ACTIVE") return this.changeStatus(id, { status: "ACTIVE" });
    return this.getById(id);
  }

  /**
   * RESCINDIR — the only way out of an ACTIVE rental (CANCELLED is for one
   * that never started). Ends it on `date` (calendar day: the settlement/
   * statement bill up to it), records why (several reasons; OTHER needs a
   * text), turns auto-billing off and frees the vehicle (SYSTEM rentals, as
   * on any return). Cancelling the open charges due AFTER `date` is the
   * caller's job (billing lives outside this service) — see the v1 route.
   * `today` = the calendar day in Brasília (a date can't be in the future).
   */
  async terminate(
    id: string,
    input: {
      date: string;
      reasons: string[];
      otherReason?: string | null;
      notes?: string | null;
      byUserId: string | null;
      today: Date;
    },
  ): Promise<Rental> {
    const rental = await this.getById(id);
    if (rental.status !== "ACTIVE") {
      throw new ConflictError("Só uma locação ativa pode ser rescindida");
    }
    const field = (name: string, message: string) =>
      new ValidationError(message, { [name]: message });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
      throw field("date", "Informe a data da rescisão");
    }
    const date = new Date(`${input.date}T00:00:00.000Z`);
    if (date < utcStartOfDay(rental.startDate)) {
      throw field("date", "A rescisão não pode ser antes do início da locação");
    }
    if (date > input.today) throw field("date", "A rescisão não pode ser no futuro");
    const reasons = [...new Set(input.reasons)];
    if (!reasons.length) throw field("reasons", "Escolha ao menos um motivo");
    const unknown = reasons.filter(
      (r) => !(RENTAL_TERMINATION_REASONS as readonly string[]).includes(r),
    );
    if (unknown.length) throw field("reasons", `Motivo inválido: ${unknown.join(", ")}`);
    const otherReason = input.otherReason?.trim() || null;
    if (reasons.includes("OTHER") && !otherReason) {
      throw field("otherReason", "Descreva o motivo");
    }

    const updated = await this.repo.terminate(id, {
      date,
      reasons: reasons as RentalTerminationReason[],
      otherReason: reasons.includes("OTHER") ? otherReason : null,
      notes: input.notes?.trim() || null,
      byUserId: input.byUserId,
    });
    this.events.publish({
      type: "rental.status_changed",
      payload: { id: updated.id, code: updated.code, status: updated.status },
    });
    await this.syncVehicle(updated);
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

/** The UTC calendar day of a date (midnight). */
function utcStartOfDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
