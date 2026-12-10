import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";

/**
 * The customer's debts WITH US as the ficha shows them: each one's standing
 * (paid from rent + paid direct, both DERIVED — never a column), its direct
 * payments and attachments (ownerType=CUSTOMER_DEBT). Also the body of every
 * customer-debt write.
 */
export async function customerDebtsView(customerId: string) {
  await container.customers.getById(customerId); // 404
  const overview = await container.customerDebts.overview(customerId);
  const docs = await container.documents.listByOwnerIds(
    "CUSTOMER_DEBT",
    overview.standings.map((s) => s.debt.id),
  );
  return {
    customerId,
    totalBalance: overview.totalBalance,
    /** Debt share per week today, summing the active rentals. */
    weeklyShare: overview.weeklyShare,
    /** Debts + the open rent of ENDED rentals: everything the customer owes. */
    totalOwed: overview.totalOwed,
    /** Open rent of ended rentals — derived from the ledger, never stored. */
    rentBalances: overview.rentBalances,
    items: overview.standings.map((s, i, all) => ({
      id: s.debt.id,
      origin: s.debt.origin,
      description: s.debt.description,
      amount: s.debt.amount,
      incurredAt: s.debt.incurredAt,
      startsAt: s.debt.startsAt,
      notes: s.debt.notes,
      /** The maintenance / expense of ours the customer pays back (null = none). */
      maintenanceId: s.debt.maintenanceId,
      expenseId: s.debt.expenseId,
      createdAt: s.debt.createdAt,
      paidFromRent: s.paidFromRent,
      paidDirect: s.paidDirect,
      balance: s.balance,
      settledAt: s.settledAt,
      /** The rental whose balance was transferred into this debt (null = registered by hand). */
      transferredFrom: overview.transferredFrom[s.debt.id] ?? null,
      /**
       * "~N semana(s) para quitar" — only the FIRST open debt of the queue is
       * being paid down now, at the weekly debt share; null otherwise.
       */
      weeksToPayOff:
        s.balance > 0 &&
        i === all.findIndex((x) => x.balance > 0) &&
        overview.weeklyShare > 0
          ? Math.ceil(s.balance / overview.weeklyShare)
          : null,
      payments: s.payments.map((p) => ({
        id: p.id,
        amount: p.amount,
        paidAt: p.paidAt,
        notes: p.notes,
        createdAt: p.createdAt,
      })),
      documents: docs.filter((d) => d.ownerId === s.debt.id).map(toDocumentDto),
    })),
  };
}

/** The customer a customer-debt belongs to (404 if the debt doesn't exist). */
export async function customerOfDebt(debtId: string): Promise<string> {
  const debt = await container.customerDebts.findById(debtId);
  if (!debt) throw new NotFoundError("CustomerDebt", debtId);
  return debt.customerId;
}

type Body = Record<string, unknown>;

/** JSON body → the core input (the core validates, with the gestão's messages). */
export function readCustomerDebtBody(body: Body) {
  const str = (v: unknown) => (v == null ? "" : String(v).trim());
  return {
    origin: str(body.origin),
    description: str(body.description) || null,
    amount: Number(body.amount),
    incurredAt: str(body.incurredAt),
    startsAt: str(body.startsAt),
    notes: str(body.notes) || null,
    maintenanceId: str(body.maintenanceId) || null,
    expenseId: str(body.expenseId) || null,
  };
}
