import { Prisma, type PrismaClient } from "@prisma/client";
import { COMMITTED_RENTAL_STATUSES } from "@/core/rentals/rental-status-sets";
import { ConflictError, NotFoundError, ValidationError } from "@/core/shared/errors";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import { isOpenRentalConflict } from "./rental-write-errors";
import { optimisticUpdate } from "@/core/rentals/optimistic-update";
import { paginate, type Page } from "@/core/shared/pagination";
import { currentRateOf, normalizeSegments, type RateSegment } from "@/core/rentals/rate-segments";
import { todayISOInBrasilia } from "@/core/shared/date";
import type { RatePeriod } from "@/core/vehicles/vehicle.entity";
import type { ChargeChannel } from "@/core/payments/payment.entity";
import type {
  CautionInstallment,
  CautionType,
  PaymentMethod,
  Rental,
  RentalSource,
  RentalStatus,
  RentBillingTiming,
  WaivedDay,
  RentCredit,
  AdditionalDriver,
  RentalTerminationReason,
  MaintenanceRule,
  PendingFirstCharge,
} from "@/core/rentals/rental.entity";
import { DEFAULT_DAILY_SKIP_WEEKDAYS } from "@/core/rentals/rental.entity";
import type {
  CreateRentalData,
  ListRentalsFilter,
  RentalRepository,
  TerminateRentalData,
  UpdateRentalData,
  RentalHandoverData,
  RentalJsonPatch,
} from "@/core/rentals/rental.repository";

const rentalInclude = {
  customer: true,
  vehicle: { include: { model: { include: { brand: true } } } },
} satisfies Prisma.RentalInclude;

type RentalRow = Prisma.RentalGetPayload<{ include: typeof rentalInclude }>;

/**
 * The stored segments (normalized) and the CURRENT rate/period derived from
 * them for today in Brasília — the `rate`/`ratePeriod` columns are only a
 * copy for SQL readers. No segment at all (very old row) = the columns.
 */
function rateOf(row: { rate: Prisma.Decimal; ratePeriod: string; rateSegments: Prisma.JsonValue }) {
  const stored = { rate: row.rate.toNumber(), ratePeriod: row.ratePeriod as RatePeriod };
  const segments = normalizeSegments((row.rateSegments as RateSegment[] | null) ?? [], stored.ratePeriod);
  const current = segments.length ? currentRateOf(segments, todayISOInBrasilia()) : stored;
  return { segments, current, stored };
}

function toEntity(row: RentalRow): Rental {
  const { segments, current } = rateOf(row);
  return {
    id: row.id,
    code: row.code,
    customer: {
      id: row.customer.id,
      name: row.customer.name,
      document: fieldCipher.decrypt(row.customer.document), // encrypted at rest
    },
    vehicle: {
      id: row.vehicle.id,
      plate: row.vehicle.plate,
      brand: row.vehicle.model.brand.name,
      model: row.vehicle.model.name,
      year: row.vehicle.year,
    },
    startDate: row.startDate,
    endDate: row.endDate,
    rate: current.rate,
    ratePeriod: current.ratePeriod,
    paymentMethod: (row.paymentMethod as PaymentMethod | null) ?? null,
    paymentWeekday: row.paymentWeekday,
    autoBillingEnabled: row.autoBillingEnabled,
    cautionAutoBilling: row.cautionAutoBilling,
    maintenanceRule: row.maintenanceRule as MaintenanceRule,
    reimbursementAllowed: row.reimbursementAllowed,
    rentBillingTiming: row.rentBillingTiming as RentBillingTiming,
    // O DB guarda ASAAS/MANUAL; o domínio fala a mesma língua do
    // `Payment.provider` ("asaas"/"manual"), que é o que o canal produz.
    billingChannel: row.billingChannel === "MANUAL" ? "manual" : "asaas",
    pendingFirstCharge: row.pendingFirstChargeDate
      ? {
          dueDate: row.pendingFirstChargeDate.toISOString().slice(0, 10),
          amount: row.pendingFirstChargeAmount === "PRORATED" ? "PRORATED" : "FULL",
        }
      : null,
    billingSkipWeekdays: row.billingSkipWeekdays,
    billingWaivedDays: (row.billingWaivedDays as WaivedDay[] | null) ?? [],
    rentCredits: (row.rentCredits as RentCredit[] | null) ?? [],
    additionalDrivers: (row.additionalDrivers as AdditionalDriver[] | null) ?? [],
    rateSegments: segments,
    version: row.version,
    rentReconcileFrom: row.rentReconcileFrom,
    handoverAt: row.handoverAt,
    cautionType: (row.cautionType as CautionType | null) ?? null,
    cautionTotal: row.cautionTotal ? row.cautionTotal.toNumber() : null,
    cautionInstallmentValue: row.cautionInstallmentValue
      ? row.cautionInstallmentValue.toNumber()
      : null,
    cautionWeekday: row.cautionWeekday,
    cautionInstallments:
      (row.cautionInstallments as CautionInstallment[] | null) ?? null,
    status: row.status as RentalStatus,
    source: row.source as RentalSource,
    notes: row.notes,
    termination: row.terminatedAt
      ? {
          date: row.terminatedAt,
          reasons: row.terminationReasons as RentalTerminationReason[],
          otherReason: row.terminationOtherReason,
          notes: row.terminationNotes,
          byUserId: row.terminatedByUserId,
          at: row.terminationRecordedAt ?? row.updatedAt,
        }
      : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// Maps the domain's caução installment list to a Prisma Json write value.
function writeData<T extends { cautionInstallments: CautionInstallment[] | null }>(
  data: T,
) {
  return {
    ...data,
    cautionInstallments:
      data.cautionInstallments == null
        ? Prisma.DbNull
        : (data.cautionInstallments as unknown as Prisma.InputJsonValue),
  };
}

// A bad customerId/vehicleId surfaces as a foreign-key violation; a second
// open rental of the vehicle as the partial unique index.
function mapWriteError(error: unknown): unknown {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2003"
  ) {
    return new ValidationError("Cliente ou veículo inválido");
  }
  if (isOpenRentalConflict(error)) {
    return new ConflictError(
      "Este veículo já está em outra locação em andamento. Encerre ou cancele a outra antes.",
      { vehicleId: "Veículo já está em outra locação em andamento" },
    );
  }
  return error;
}

/** Optimistic writes of the Json lists: tries before giving up with 409. */
const JSON_WRITE_ATTEMPTS = 4;

export class PrismaRentalRepository implements RentalRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateRentalData): Promise<Rental> {
    try {
      const row = await this.db.rental.create({
        data: {
          ...writeData(data),
          billingSkipWeekdays:
            data.ratePeriod === "DAILY" ? [...DEFAULT_DAILY_SKIP_WEEKDAYS] : [],
          // O 1º trecho da linha do tempo: o valor combinado, desde o início.
          rateSegments: [
            {
              from: data.startDate.toISOString().slice(0, 10),
              rate: data.rate,
              ratePeriod: data.ratePeriod,
              debtShare: 0,
              debtSharePeriod: "WEEKLY",
            },
          ] as unknown as Prisma.InputJsonValue,
        },
        include: rentalInclude,
      });
      return toEntity(row);
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async findById(id: string): Promise<Rental | null> {
    const row = await this.db.rental.findUnique({
      where: { id },
      include: rentalInclude,
    });
    return row ? toEntity(row) : null;
  }

  async findByIds(ids: string[]): Promise<Rental[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.rental.findMany({
      where: { id: { in: ids } },
      include: rentalInclude,
    });
    return rows.map(toEntity);
  }

  async listByCustomer(customerId: string): Promise<Rental[]> {
    const rows = await this.db.rental.findMany({
      where: { customerId },
      include: rentalInclude,
      orderBy: { startDate: "desc" }, // newest first
    });
    return rows.map(toEntity);
  }

  async listActive(): Promise<Rental[]> {
    const rows = await this.db.rental.findMany({
      where: { status: "ACTIVE" },
      include: rentalInclude,
      orderBy: { startDate: "desc" },
    });
    return rows.map(toEntity);
  }

  async listAll(): Promise<Rental[]> {
    const rows = await this.db.rental.findMany({
      include: rentalInclude,
      orderBy: { startDate: "asc" },
    });
    return rows.map(toEntity);
  }

  async listOpenSystem(statuses: readonly RentalStatus[]): Promise<Rental[]> {
    const rows = await this.db.rental.findMany({
      where: { source: "SYSTEM", status: { in: [...statuses] } },
      include: rentalInclude,
    });
    return rows.map(toEntity);
  }

  async findOpenByVehicle(vehicleId: string, statuses: readonly RentalStatus[], exceptId?: string): Promise<Rental[]> {
    const rows = await this.db.rental.findMany({
      where: {
        vehicleId,
        source: "SYSTEM",
        status: { in: [...statuses] },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      include: rentalInclude,
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async findActiveByVehicleIds(vehicleIds: string[]): Promise<Rental[]> {
    if (vehicleIds.length === 0) return [];
    const rows = await this.db.rental.findMany({
      where: { vehicleId: { in: vehicleIds }, status: "ACTIVE" },
      include: rentalInclude,
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async list(filter: ListRentalsFilter): Promise<Page<Rental>> {
    const where: Prisma.RentalWhereInput = {
      status: filter.status,
      customerId: filter.customerId,
      vehicleId: filter.vehicleId,
      ...(filter.search
        ? {
            OR: [
              { code: { contains: filter.search, mode: "insensitive" } },
              {
                customer: {
                  name: { contains: filter.search, mode: "insensitive" },
                },
              },
              {
                vehicle: {
                  plate: { contains: filter.search, mode: "insensitive" },
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.db.rental.findMany({
        where,
        include: rentalInclude,
        orderBy: { createdAt: "desc" },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      this.db.rental.count({ where }),
    ]);

    return paginate(rows.map(toEntity), total, filter);
  }

  async update(id: string, data: UpdateRentalData): Promise<Rental> {
    try {
      const row = await this.db.rental.update({
        where: { id },
        data: writeData(data),
        include: rentalInclude,
      });
      return toEntity(row);
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async terminate(id: string, data: TerminateRentalData): Promise<Rental> {
    const row = await this.db.rental.update({
      where: { id },
      data: {
        status: "RETURNED",
        endDate: data.date,
        autoBillingEnabled: false,
        terminatedAt: data.date,
        terminationReasons: data.reasons,
        terminationOtherReason: data.otherReason,
        terminationNotes: data.notes,
        terminatedByUserId: data.byUserId,
        terminationRecordedAt: new Date(),
      },
      include: rentalInclude,
    });
    return toEntity(row);
  }

  async updateStatus(id: string, status: RentalStatus): Promise<Rental> {
    try {
      const row = await this.db.rental.update({
        where: { id },
        data: { status },
        include: rentalInclude,
      });
      return toEntity(row);
    } catch (error) {
      throw mapWriteError(error);
    }
  }

  async setAutoBilling(
    id: string,
    enabled: boolean,
    channel?: ChargeChannel,
    pendingFirstCharge: PendingFirstCharge | null = null,
  ): Promise<Rental> {
    const pending = enabled ? pendingFirstCharge : null;
    const row = await this.db.rental.update({
      where: { id },
      data: {
        autoBillingEnabled: enabled,
        pendingFirstChargeDate: pending ? new Date(`${pending.dueDate}T00:00:00.000Z`) : null,
        pendingFirstChargeAmount: pending ? pending.amount : null,
        // Desligar não mexe no canal: ele é a decisão tomada ao ligar, e
        // preservá-lo deixa o próximo "ligar" pré-selecionado certo.
        ...(enabled && channel
          ? { billingChannel: channel === "manual" ? "MANUAL" : "ASAAS" }
          : {}),
      },
      include: rentalInclude,
    });
    return toEntity(row);
  }

  async clearPendingFirstCharge(id: string): Promise<void> {
    await this.db.rental.update({
      where: { id },
      data: { pendingFirstChargeDate: null, pendingFirstChargeAmount: null },
    });
  }

  async setBillingSkipWeekdays(id: string, weekdays: number[]): Promise<Rental> {
    const row = await this.db.rental.update({
      where: { id },
      data: { billingSkipWeekdays: weekdays },
      include: rentalInclude,
    });
    return toEntity(row);
  }

  async updateJsonFields(id: string, mutate: (rental: Rental) => RentalJsonPatch | null): Promise<Rental> {
    const { current, written } = await optimisticUpdate({
      read: async () => {
        const row = await this.db.rental.findUnique({ where: { id }, include: rentalInclude });
        if (!row) throw new NotFoundError("Rental", id);
        return toEntity(row);
      },
      mutate,
      write: async (version, patch) => {
        const data: Prisma.RentalUpdateManyMutationInput = { version: { increment: 1 } };
        if (patch.billingWaivedDays) data.billingWaivedDays = patch.billingWaivedDays as unknown as Prisma.InputJsonValue;
        if (patch.rentCredits) data.rentCredits = patch.rentCredits as unknown as Prisma.InputJsonValue;
        if (patch.additionalDrivers) data.additionalDrivers = patch.additionalDrivers as unknown as Prisma.InputJsonValue;
        if (patch.rateSegments) {
          // The stored copy of the current value goes in the SAME update.
          const now = currentRateOf(patch.rateSegments, todayISOInBrasilia());
          data.rateSegments = patch.rateSegments as unknown as Prisma.InputJsonValue;
          data.rate = now.rate;
          data.ratePeriod = now.ratePeriod;
        }
        const { count } = await this.db.rental.updateMany({ where: { id, version }, data });
        return count === 1;
      },
      attempts: JSON_WRITE_ATTEMPTS,
    });
    if (!written) return current;
    const saved = await this.db.rental.findUnique({ where: { id }, include: rentalInclude });
    if (!saved) throw new NotFoundError("Rental", id);
    return toEntity(saved);
  }

  async refreshStoredCurrentRate(id: string): Promise<{ ratePeriod: RatePeriod } | null> {
    const row = await this.db.rental.findUnique({
      where: { id },
      select: { rate: true, ratePeriod: true, rateSegments: true, version: true },
    });
    if (!row) return null;
    const { segments, current, stored } = rateOf(row);
    if (!segments.length) return null;
    if (current.rate === stored.rate && current.ratePeriod === stored.ratePeriod) return null;
    // Only if the segments are still the ones just read (no version bump: the
    // Json lists don't change).
    const { count } = await this.db.rental.updateMany({
      where: { id, version: row.version },
      data: { rate: current.rate, ratePeriod: current.ratePeriod },
    });
    return count === 1 && current.ratePeriod !== stored.ratePeriod ? { ratePeriod: current.ratePeriod } : null;
  }

  async setHandover(id: string, data: RentalHandoverData): Promise<Rental> {
    const row = await this.db.rental.update({
      where: { id },
      data,
      include: rentalInclude,
    });
    return toEntity(row);
  }

  async setRentReconcileFrom(id: string, from: Date | null): Promise<Rental> {
    const row = await this.db.rental.update({
      where: { id },
      data: { rentReconcileFrom: from },
      include: rentalInclude,
    });
    return toEntity(row);
  }

  async setCautionAutoBilling(id: string, enabled: boolean): Promise<Rental> {
    const row = await this.db.rental.update({
      where: { id },
      data: { cautionAutoBilling: enabled },
      include: rentalInclude,
    });
    return toEntity(row);
  }

  async setMaintenanceRule(id: string, rule: MaintenanceRule, reimbursementAllowed: boolean): Promise<Rental> {
    const row = await this.db.rental.update({
      where: { id },
      data: { maintenanceRule: rule, reimbursementAllowed },
      include: rentalInclude,
    });
    return toEntity(row);
  }

  async listCautionAutoBilling(): Promise<Rental[]> {
    const rows = await this.db.rental.findMany({
      where: {
        cautionAutoBilling: true,
        status: { in: [...COMMITTED_RENTAL_STATUSES] },
      },
      include: rentalInclude,
    });
    return rows.map(toEntity);
  }

  async listAutoBillingActive(): Promise<Rental[]> {
    const rows = await this.db.rental.findMany({
      where: { status: "ACTIVE", autoBillingEnabled: true },
      include: rentalInclude,
    });
    return rows.map(toEntity);
  }

  async delete(id: string): Promise<void> {
    try {
      await this.db.rental.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new ConflictError(
          "Não é possível excluir: a locação possui pagamentos vinculados",
        );
      }
      throw error;
    }
  }
}
