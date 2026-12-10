import { randomUUID } from "node:crypto";
import { Prisma, type Payment as PaymentRow, type PrismaClient } from "@prisma/client";
import type { AdditionalDriver, RentCredit } from "@/core/rentals/rental.entity";
import { ConflictError, duplicateRentChargeError } from "@/core/shared/errors";
import { countsInMetrics } from "@/core/customers/counts-in-metrics";
import { OUT_OF_METRICS } from "@/infra/db/metrics-scope";
import {
  MANUAL_PROVIDER,
  type Payment,
  type PaymentPurpose,
  type PaymentStatus,
} from "@/core/payments/payment.entity";
import type { PaymentMethod } from "@/core/ports/payment-gateway.port";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import type {
  ChargeReservation,
  CreatePaymentData,
  DelinquencyStats,
  OpenCharge,
  PaymentRepository,
  PaymentSummary,
} from "@/core/payments/payment.repository";

export function toEntity(row: PaymentRow): Payment {
  return {
    id: row.id,
    rentalId: row.rentalId,
    provider: row.provider,
    externalId: row.externalId,
    externalReference: row.externalReference,
    purpose: row.purpose as PaymentPurpose,
    label: row.label,
    method: row.method as PaymentMethod,
    status: row.status as PaymentStatus,
    amount: row.amount.toNumber(),
    dueDate: row.dueDate,
    referenceDate: row.referenceDate,
    invoiceUrl: row.invoiceUrl,
    customerId: row.customerId,
    // `!= null`, não truthy: 0% (diária) é valor, não ausência — senão cai
    // no default de 10% e a tela inventa multa.
    finePercent: row.finePercent != null ? row.finePercent.toNumber() : null,
    interestPercent:
      row.interestPercent != null ? row.interestPercent.toNumber() : null,
    paidValue: row.paidValue ? row.paidValue.toNumber() : null,
    netValue: row.netValue ? row.netValue.toNumber() : null,
    paidAt: row.paidAt,
    settledByReceipt: row.settledByReceipt,
    acceptsCard: row.acceptsCard,
    cardInstallments: row.cardInstallments,
    cardPassFees: row.cardPassFees,
    cardPassInstallmentFee: row.cardPassInstallmentFee,
    cardPassAnticipation: row.cardPassAnticipation,
    surchargeIncluded: row.surchargeIncluded ? row.surchargeIncluded.toNumber() : null,
    feesIncluded: row.feesIncluded ? row.feesIncluded.toNumber() : null,
    sendPending: row.sendPending,
    createdAt: row.createdAt,
  };
}

const SUMMARY = { id: true, rentalId: true, customerId: true, status: true, purpose: true } as const;
const summary = (row: { id: string; rentalId: string | null; customerId: string | null; status: string; purpose: string }): PaymentSummary => ({
  ...row,
  status: row.status as PaymentStatus,
  purpose: row.purpose as PaymentPurpose,
});

/** The series' unique (rental, day) fired → the domain's "already exists". */
function rentDayConflict(rentDay: Date | null | undefined) {
  return (error: unknown): never => {
    if (rentDay && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw duplicateRentChargeError(rentDay.toISOString().slice(0, 10));
    }
    throw error;
  };
}

export class PrismaPaymentRepository implements PaymentRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreatePaymentData): Promise<Payment> {
    const row = await this.db.payment.create({ data }).catch(rentDayConflict(data.rentDay));
    return toEntity(row);
  }

  async reserve(data: CreatePaymentData, reservation: ChargeReservation | null): Promise<Payment> {
    const row = await this.db
      .$transaction(async (tx) => {
        const created = await tx.payment.create({ data });
        const takes = reservation && (reservation.discounts.length > 0 || reservation.driverFeeIds.length > 0);
        if (!takes || !data.rentalId) return created;

        // The rental's JSON lists (credits, drivers) are read-modify-write:
        // lock the row so a concurrent emission waits for this one.
        await tx.$queryRaw`SELECT "id" FROM "rentals" WHERE "id" = ${data.rentalId} FOR UPDATE`;
        const rental = await tx.rental.findUniqueOrThrow({
          where: { id: data.rentalId },
          select: { rentCredits: true, additionalDrivers: true },
        });
        const credits = [...((rental.rentCredits as unknown as RentCredit[] | null) ?? [])];
        const now = new Date();
        for (const d of reservation.discounts) {
          const creditId = randomUUID();
          const { count } = await tx.chargeDiscount.updateMany({
            where: { id: d.id, status: "PENDING", appliedPaymentId: null },
            data: { status: "APPLIED", appliedPaymentId: created.id, rentCreditId: creditId, appliedAt: now },
          });
          if (count !== 1) {
            throw new ConflictError("Um desconto desta locação acabou de entrar em outra cobrança. Tente de novo.");
          }
          credits.push({
            id: creditId,
            date: reservation.creditDate,
            amount: d.amount,
            reason: d.reason,
            showInReport: true,
          });
        }
        const feeIds = new Set(reservation.driverFeeIds);
        const drivers = ((rental.additionalDrivers as unknown as AdditionalDriver[] | null) ?? []).map((d) => {
          if (!feeIds.has(d.id)) return d;
          feeIds.delete(d.id);
          if (d.feeStatus !== "PENDING") {
            throw new ConflictError("A taxa de um condutor adicional acabou de entrar em outra cobrança. Tente de novo.");
          }
          return { ...d, feeStatus: "APPLIED" as const, feePaymentId: created.id, feeAppliedAt: now.toISOString() };
        });
        if (feeIds.size > 0) throw new ConflictError("Condutor adicional não encontrado na locação.");
        credits.sort((a, b) => a.date.localeCompare(b.date));
        await tx.rental.update({
          where: { id: data.rentalId },
          data: {
            // Bumps the optimistic version: concurrent updateJsonFields writers retry.
            version: { increment: 1 },
            rentCredits: credits as unknown as Prisma.InputJsonValue,
            additionalDrivers: drivers as unknown as Prisma.InputJsonValue,
          },
        });
        return created;
      })
      .catch(rentDayConflict(data.rentDay));
    return toEntity(row);
  }

  async confirmSent(
    id: string,
    data: { externalId: string; externalReference: string; status: PaymentStatus; invoiceUrl: string | null },
  ): Promise<Payment> {
    const row = await this.db.payment.update({
      where: { id },
      data: { ...data, sendPending: false },
    });
    return toEntity(row);
  }

  async releaseReservation(id: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const row = await tx.payment.findUnique({ where: { id }, select: { id: true, rentalId: true } });
      if (!row) return;
      const discounts = await tx.chargeDiscount.findMany({
        where: { appliedPaymentId: id },
        select: { id: true, rentCreditId: true },
      });
      if (discounts.length) {
        await tx.chargeDiscount.updateMany({
          where: { appliedPaymentId: id },
          data: { status: "PENDING", appliedPaymentId: null, rentCreditId: null, appliedAt: null },
        });
      }
      if (row.rentalId) {
        await tx.$queryRaw`SELECT "id" FROM "rentals" WHERE "id" = ${row.rentalId} FOR UPDATE`;
        const rental = await tx.rental.findUnique({
          where: { id: row.rentalId },
          select: { rentCredits: true, additionalDrivers: true },
        });
        if (rental) {
          const creditIds = new Set(discounts.map((d) => d.rentCreditId).filter(Boolean));
          const credits = ((rental.rentCredits as unknown as RentCredit[] | null) ?? []).filter(
            (c) => !creditIds.has(c.id),
          );
          const drivers = ((rental.additionalDrivers as unknown as AdditionalDriver[] | null) ?? []).map((d) =>
            d.feePaymentId === id && d.feeStatus === "APPLIED"
              ? { ...d, feeStatus: "PENDING" as const, feePaymentId: null, feeAppliedAt: null }
              : d,
          );
          await tx.rental.update({
            where: { id: row.rentalId },
            data: {
              // Bumps the optimistic version: concurrent updateJsonFields writers retry.
              version: { increment: 1 },
              rentCredits: credits as unknown as Prisma.InputJsonValue,
              additionalDrivers: drivers as unknown as Prisma.InputJsonValue,
            },
          });
        }
      }
      await tx.payment.delete({ where: { id } });
    });
  }

  async listSendPending(): Promise<Payment[]> {
    const rows = await this.db.payment.findMany({
      where: { sendPending: true },
      orderBy: { createdAt: "asc" },
    });
    return rows.map(toEntity);
  }

  async listByRental(rentalId: string): Promise<Payment[]> {
    const rows = await this.db.payment.findMany({
      where: { rentalId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async listByCustomer(
    customerId: string,
    filter?: { provider?: string },
  ): Promise<Payment[]> {
    const rows = await this.db.payment.findMany({
      where: {
        ...(filter?.provider ? { provider: filter.provider } : {}),
        customerId,
      },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async findById(id: string): Promise<Payment | null> {
    const row = await this.db.payment.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async byIds(ids: string[]): Promise<Payment[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.payment.findMany({ where: { id: { in: ids } } });
    return rows.map(toEntity);
  }

  async existsForRentalOnDate(
    rentalId: string,
    purpose: PaymentPurpose,
    dueDate: Date,
  ): Promise<boolean> {
    const start = new Date(
      Date.UTC(
        dueDate.getUTCFullYear(),
        dueDate.getUTCMonth(),
        dueDate.getUTCDate(),
      ),
    );
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 1);
    const count = await this.db.payment.count({
      where: {
        rentalId,
        purpose,
        OR: [
          { referenceDate: { gte: start, lt: end } },
          { referenceDate: null, dueDate: { gte: start, lt: end } },
        ],
      },
    });
    return count > 0;
  }

  async latestRentDueDate(rentalId: string): Promise<Date | null> {
    const row = await this.db.payment.findFirst({
      where: { rentalId, purpose: "RENT", dueDate: { not: null } },
      orderBy: { dueDate: "desc" },
      select: { dueDate: true },
    });
    return row?.dueDate ?? null;
  }

  async latestRentCharge(
    rentalId: string,
  ): Promise<{ dueDate: Date; amount: number } | null> {
    const row = await this.db.payment.findFirst({
      where: { rentalId, purpose: "RENT", dueDate: { not: null } },
      orderBy: { dueDate: "desc" },
      select: { dueDate: true, referenceDate: true, amount: true },
    });
    // A vigência, não o vencimento: cobrança empurrada de domingo/feriado
    // (ou regerada para outro dia) segue a série do dia que ela cobre.
    return row?.dueDate
      ? { dueDate: row.referenceDate ?? row.dueDate, amount: row.amount.toNumber() }
      : null;
  }

  async deleteById(id: string): Promise<void> {
    await this.db.payment.delete({ where: { id } });
  }

  async listOpenDueUpTo(day: Date): Promise<OpenCharge[]> {
    // `dueDate` é data de calendário (meia-noite UTC); o dia informado entra
    // inteiro, e tudo o que venceu antes dele também.
    const start = new Date(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()),
    );
    const end = new Date(start.getTime() + 86_400_000);

    const rows = await this.db.payment.findMany({
      where: {
        dueDate: { lt: end },
        status: { in: ["PENDING", "OVERDUE"] },
        // Mesmo recorte da inadimplência: o que chegou ao provedor mais o que
        // nasceu manual. Fica de fora o rascunho que nunca saiu.
        OR: [{ externalId: { not: null } }, { provider: MANUAL_PROVIDER }],
      },
      // `Payment.customerId` é escalar (não há relação com Customer), então o
      // dono vem numa segunda consulta, por id — e não um findUnique por linha.
      include: { rental: { select: { code: true } } },
      // Mais recente primeiro (hoje no topo, o atraso mais antigo no fim).
      orderBy: [{ dueDate: "desc" }, { createdAt: "asc" }],
    });

    const ownerOf = (row: (typeof rows)[number]) => row.customerId;

    const ownerIds = [
      ...new Set(rows.map(ownerOf).filter((id): id is string => Boolean(id))),
    ];
    const owners = ownerIds.length
      ? await this.db.customer.findMany({
          where: { id: { in: ownerIds } },
          select: { id: true, name: true, isTest: true, excludeFromMetrics: true },
        })
      : [];
    const ownerById = new Map(owners.map((c) => [c.id, c]));

    const out: OpenCharge[] = [];
    for (const row of rows) {
      const ownerId = ownerOf(row);
      const owner = ownerId ? ownerById.get(ownerId) : null;
      if (owner && !countsInMetrics(owner)) continue; // cliente fora das métricas
      out.push({
        payment: toEntity(row),
        customerId: ownerId,
        customerName: owner?.name ?? "Sem cliente",
        rentalCode: row.rental?.code ?? null,
      });
    }
    return out;
  }

  async delinquencyStats(): Promise<DelinquencyStats> {
    // Customers out of the metrics (test or excluded) — their charges skip.
    const excludedRows = await this.db.customer.findMany({
      where: OUT_OF_METRICS,
      select: { id: true },
    });
    const excluded = new Set(excludedRows.map((c) => c.id));

    // Contam as cobranças que chegaram ao provedor (elo fino) MAIS as manuais
    // (pagas no nosso pix, sem externalId): o cliente que paga por fora também
    // atrasa, e a inadimplência tem que enxergá-lo. Fica de fora só o rascunho
    // de cobrança do gateway que nunca saiu.
    const rows = await this.db.payment.findMany({
      where: {
        OR: [{ externalId: { not: null } }, { provider: MANUAL_PROVIDER }],
      },
      select: {
        status: true,
        purpose: true,
        amount: true,
        dueDate: true,
        paidAt: true,
        customerId: true,
      },
    });

    const overdue = { count: 0, amount: 0 };
    const pending = { count: 0, amount: 0 };
    const paid = { count: 0, lateCount: 0, avgDaysLate: 0 };
    const overdueByPurpose = new Map<PaymentPurpose, { count: number; amount: number }>();
    let lateDaysTotal = 0;
    // Per-customer breakdowns (WHO): currently overdue + late-payment history.
    const overdueByCustomer = new Map<string, { amount: number; count: number }>();
    const lateByCustomer = new Map<string, { lateDays: number; lateCount: number }>();

    const DAY = 24 * 60 * 60 * 1000;
    // "Hoje" em Brasília como data de calendário (meia-noite UTC, como o
    // `dueDate`). Comparar com o relógio (`Date.now()`) virava inadimplente a
    // cobrança que vence HOJE já a partir das 21h de ONTEM — e o dia todo de
    // hoje. Quem vence hoje só está atrasado a partir de amanhã.
    const today = todayCalendarInBrasilia().getTime();
    for (const r of rows) {
      const owner = r.customerId;
      if (owner && excluded.has(owner)) continue;
      const amount = r.amount.toNumber();
      const purpose = r.purpose as PaymentPurpose;
      // A PENDING charge past its due date is effectively overdue (the provider
      // only flips to OVERDUE a bit later) — count it as inadimplência now.
      // "Past due" = due date BEFORE today; the due day itself is still on time.
      const isOpen = r.status === "OVERDUE" || r.status === "PENDING";
      const pastDue = r.dueDate ? r.dueDate.getTime() < today : false;
      if (isOpen && (r.status === "OVERDUE" || pastDue)) {
        overdue.count++;
        overdue.amount += amount;
        const acc = overdueByPurpose.get(purpose) ?? { count: 0, amount: 0 };
        acc.count++;
        acc.amount += amount;
        overdueByPurpose.set(purpose, acc);
        if (owner) {
          const c = overdueByCustomer.get(owner) ?? { amount: 0, count: 0 };
          c.amount += amount;
          c.count++;
          overdueByCustomer.set(owner, c);
        }
      } else if (isOpen) {
        pending.count++;
        pending.amount += amount;
      } else if (r.status === "RECEIVED" || r.status === "CONFIRMED") {
        paid.count++;
        if (r.paidAt && r.dueDate) {
          const days = Math.floor(
            (r.paidAt.getTime() - r.dueDate.getTime()) / DAY,
          );
          if (days > 0) {
            paid.lateCount++;
            lateDaysTotal += days;
            if (owner) {
              const c = lateByCustomer.get(owner) ?? { lateDays: 0, lateCount: 0 };
              c.lateDays += days;
              c.lateCount++;
              lateByCustomer.set(owner, c);
            }
          }
        }
      }
    }
    paid.avgDaysLate = paid.lateCount
      ? Math.round(lateDaysTotal / paid.lateCount)
      : 0;

    // Resolve names for the customers appearing in either breakdown.
    const ids = new Set<string>([
      ...overdueByCustomer.keys(),
      ...lateByCustomer.keys(),
    ]);
    const names = new Map<string, string>();
    if (ids.size > 0) {
      const custs = await this.db.customer.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true, name: true },
      });
      for (const c of custs) names.set(c.id, c.name);
    }

    const delinquentCustomers = [...overdueByCustomer.entries()]
      .map(([customerId, v]) => ({
        customerId,
        name: names.get(customerId) ?? "Cliente",
        amount: v.amount,
        count: v.count,
      }))
      .sort((a, b) => b.amount - a.amount);

    const topLatePayers = [...lateByCustomer.entries()]
      .map(([customerId, v]) => ({
        customerId,
        name: names.get(customerId) ?? "Cliente",
        lateCount: v.lateCount,
        avgDaysLate: Math.round(v.lateDays / v.lateCount),
      }))
      .sort((a, b) => b.lateCount - a.lateCount || b.avgDaysLate - a.avgDaysLate)
      .slice(0, 5);

    return {
      overdue,
      pending,
      paid,
      overdueByPurpose: [...overdueByPurpose.entries()].map(([purpose, v]) => ({
        purpose,
        ...v,
      })),
      delinquentCustomers,
      topLatePayers,
    };
  }

  async findByExternalId(
    provider: string,
    externalId: string,
  ): Promise<PaymentSummary | null> {
    const row = await this.db.payment.findFirst({
      where: { provider, externalId },
      select: SUMMARY,
    });
    return row ? summary(row) : null;
  }

  async updateStatus(
    id: string,
    status: PaymentStatus,
  ): Promise<PaymentSummary> {
    const row = await this.db.payment.update({
      where: { id },
      data: { status },
      select: SUMMARY,
    });
    return summary(row);
  }

  async updateDetails(
    id: string,
    data: {
      amount?: number;
      dueDate?: Date | null;
      status?: PaymentStatus;
      invoiceUrl?: string | null;
      paidValue?: number | null;
      netValue?: number | null;
      paidAt?: Date | null;
      settledByReceipt?: boolean;
      referenceDate?: Date | null;
      acceptsCard?: boolean;
      cardInstallments?: boolean;
      cardPassFees?: boolean;
      cardPassInstallmentFee?: boolean;
      cardPassAnticipation?: boolean;
      method?: PaymentMethod;
      finePercent?: number;
      interestPercent?: number;
      surchargeIncluded?: number | null;
    },
  ): Promise<PaymentSummary> {
    // A series rent charge whose vigência moves takes its dedup day along
    // (and may collide with the charge that already holds the new day).
    let rentDay: Date | undefined;
    if (data.dueDate !== undefined || data.referenceDate !== undefined) {
      const current = await this.db.payment.findUnique({
        where: { id },
        select: { rentDay: true, dueDate: true, referenceDate: true },
      });
      if (current?.rentDay) {
        const ref = data.referenceDate !== undefined ? data.referenceDate : current.referenceDate;
        const due = data.dueDate !== undefined ? data.dueDate : current.dueDate;
        const day = ref ?? due;
        if (day) rentDay = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
      }
    }
    const row = await this.db.payment.update({
      where: { id },
      data: {
        ...(rentDay ? { rentDay } : {}),
        ...(data.amount !== undefined ? { amount: data.amount } : {}),
        ...(data.dueDate !== undefined ? { dueDate: data.dueDate } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.invoiceUrl !== undefined ? { invoiceUrl: data.invoiceUrl } : {}),
        ...(data.paidValue !== undefined ? { paidValue: data.paidValue } : {}),
        ...(data.netValue !== undefined ? { netValue: data.netValue } : {}),
        ...(data.paidAt !== undefined ? { paidAt: data.paidAt } : {}),
        ...(data.settledByReceipt !== undefined
          ? { settledByReceipt: data.settledByReceipt }
          : {}),
        ...(data.referenceDate !== undefined ? { referenceDate: data.referenceDate } : {}),
        ...(data.finePercent !== undefined ? { finePercent: data.finePercent } : {}),
        ...(data.interestPercent !== undefined ? { interestPercent: data.interestPercent } : {}),
        ...(data.surchargeIncluded !== undefined ? { surchargeIncluded: data.surchargeIncluded } : {}),
        ...(data.acceptsCard !== undefined ? { acceptsCard: data.acceptsCard } : {}),
        ...(data.cardInstallments !== undefined
          ? { cardInstallments: data.cardInstallments }
          : {}),
        ...(data.cardPassFees !== undefined ? { cardPassFees: data.cardPassFees } : {}),
        ...(data.cardPassInstallmentFee !== undefined
          ? { cardPassInstallmentFee: data.cardPassInstallmentFee }
          : {}),
        ...(data.cardPassAnticipation !== undefined
          ? { cardPassAnticipation: data.cardPassAnticipation }
          : {}),
        ...(data.method !== undefined ? { method: data.method } : {}),
      },
      select: SUMMARY,
    }).catch(rentDayConflict(rentDay));
    return summary(row);
  }
}
