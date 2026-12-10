import type {
  CustomerDebt as CustomerDebtRow,
  CustomerDebtPayment as CustomerDebtPaymentRow,
  Prisma,
  PrismaClient,
} from "@prisma/client";
import type { RentCredit } from "@/core/rentals/rental.entity";
import { ConflictError, NotFoundError } from "@/core/shared/errors";
import type {
  CustomerDebt,
  CustomerDebtOrigin,
  CustomerDebtPayment,
} from "@/core/customer-debts/customer-debt.entity";
import type {
  CustomerDebtData,
  CustomerDebtRepository,
} from "@/core/customer-debts/customer-debt.repository";

function toEntity(row: CustomerDebtRow): CustomerDebt {
  return {
    id: row.id,
    customerId: row.customerId,
    origin: row.origin as CustomerDebtOrigin,
    description: row.description,
    amount: row.amount.toNumber(),
    incurredAt: row.incurredAt,
    startsAt: row.startsAt,
    notes: row.notes,
    maintenanceId: row.maintenanceId,
    expenseId: row.expenseId,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
  };
}

function toPayment(row: CustomerDebtPaymentRow): CustomerDebtPayment {
  return {
    id: row.id,
    debtId: row.debtId,
    amount: row.amount.toNumber(),
    paidAt: row.paidAt,
    notes: row.notes,
    createdAt: row.createdAt,
  };
}

/** Thrown inside a transaction when the rental changed under it (rolls back, retried). */
class StaleRental extends Error {}
const TX_ATTEMPTS = 4;

/**
 * Inside `tx`: rewrites the rental's rent credits only if nobody wrote its
 * Json lists since it was read (same optimistic `version` as the rental
 * repository's updateJsonFields).
 */
async function mutateRentCredits(
  tx: Prisma.TransactionClient,
  rentalId: string,
  mutate: (credits: RentCredit[]) => RentCredit[],
): Promise<void> {
  const row = await tx.rental.findUnique({ where: { id: rentalId }, select: { rentCredits: true, version: true } });
  if (!row) throw new NotFoundError("Locação", rentalId);
  const next = mutate((row.rentCredits as unknown as RentCredit[] | null) ?? []);
  const { count } = await tx.rental.updateMany({
    where: { id: rentalId, version: row.version },
    data: { rentCredits: next as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
  });
  if (count !== 1) throw new StaleRental();
}

export class PrismaCustomerDebtRepository implements CustomerDebtRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CustomerDebtData): Promise<CustomerDebt> {
    return toEntity(await this.db.customerDebt.create({ data }));
  }

  async update(
    id: string,
    data: Omit<CustomerDebtData, "customerId" | "createdByUserId" | "maintenanceId" | "expenseId">,
  ): Promise<CustomerDebt> {
    return toEntity(await this.db.customerDebt.update({ where: { id }, data }));
  }

  async findById(id: string): Promise<CustomerDebt | null> {
    const row = await this.db.customerDebt.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async byIds(ids: string[]): Promise<CustomerDebt[]> {
    if (!ids.length) return [];
    const rows = await this.db.customerDebt.findMany({ where: { id: { in: ids } } });
    return rows.map(toEntity);
  }

  async listByCustomer(customerId: string): Promise<CustomerDebt[]> {
    const rows = await this.db.customerDebt.findMany({
      where: { customerId },
      orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toEntity);
  }

  async delete(id: string): Promise<void> {
    await this.db.customerDebt.delete({ where: { id } });
  }

  private async retrying<T>(run: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await run();
      } catch (error) {
        if (!(error instanceof StaleRental)) throw error;
        if (attempt >= TX_ATTEMPTS) {
          throw new ConflictError("A locação foi alterada ao mesmo tempo por outra ação. Tente de novo.");
        }
      }
    }
  }

  async createWithRentCredit(
    data: CustomerDebtData,
    rentalId: string,
    credit: Omit<RentCredit, "debtId">,
  ): Promise<CustomerDebt> {
    return this.retrying(() =>
      this.db.$transaction(async (tx) => {
        const debt = await tx.customerDebt.create({ data });
        await mutateRentCredits(tx, rentalId, (credits) =>
          [...credits, { ...credit, debtId: debt.id }].sort((a, b) => a.date.localeCompare(b.date)),
        );
        return toEntity(debt);
      }),
    );
  }

  async deleteWithRentCredit(id: string, rentalId: string, creditId: string): Promise<void> {
    await this.retrying(() =>
      this.db.$transaction(async (tx) => {
        await mutateRentCredits(tx, rentalId, (credits) => credits.filter((c) => c.id !== creditId));
        await tx.customerDebt.delete({ where: { id } });
      }),
    );
  }

  async addPayment(data: {
    debtId: string;
    amount: number;
    paidAt: Date;
    notes: string | null;
    createdByUserId: string | null;
  }): Promise<CustomerDebtPayment> {
    return toPayment(await this.db.customerDebtPayment.create({ data }));
  }

  async findPayment(id: string): Promise<CustomerDebtPayment | null> {
    const row = await this.db.customerDebtPayment.findUnique({ where: { id } });
    return row ? toPayment(row) : null;
  }

  async listPayments(debtIds: string[]): Promise<CustomerDebtPayment[]> {
    if (!debtIds.length) return [];
    const rows = await this.db.customerDebtPayment.findMany({
      where: { debtId: { in: debtIds } },
      orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toPayment);
  }

  async deletePayment(id: string): Promise<void> {
    await this.db.customerDebtPayment.delete({ where: { id } });
  }
}
