import { toDocumentDto } from "@/app/api/v1/document-dto";
import type { ExpenseWithRefs } from "@/core/expenses/expense.entity";
import type { MonthItem } from "@/core/expenses/expense-month";
import { monthKeyOf } from "@/core/shared/month";
import { container } from "@/infra/container";

/** A recorded expense (GET/POST/PUT), with its receipts. */
export async function expenseDetailDto(expense: ExpenseWithRefs) {
  const documents = await container.documents.listByOwner("EXPENSE", expense.id);
  return {
    id: expense.id,
    supplier: expense.supplierId
      ? { id: expense.supplierId, name: expense.supplierName ?? "" }
      : null,
    vehicle: expense.vehicle,
    month: monthKeyOf(expense.competence),
    description: expense.description,
    amount: expense.amount,
    status: expense.status,
    paidAt: expense.paidAt,
    notes: expense.notes,
    createdByName: expense.createdByName,
    createdAt: expense.createdAt,
    updatedAt: expense.updatedAt,
    documents: documents.map(toDocumentDto),
  };
}

/**
 * Month items + how many receipts each recorded one has (one query for all).
 * Everything else comes ready from the domain — the SPA never adds things up.
 */
export async function monthItemsDto(items: MonthItem[]) {
  const ids = items.flatMap((i) => (i.expense ? [i.expense.id] : []));
  const docs = ids.length ? await container.documents.listByOwnerIds("EXPENSE", ids) : [];
  const counts = new Map<string, number>();
  for (const d of docs) counts.set(d.ownerId, (counts.get(d.ownerId) ?? 0) + 1);
  return items.map((i) => ({
    ...i,
    expense: i.expense
      ? { ...i.expense, documentCount: counts.get(i.expense.id) ?? 0 }
      : null,
  }));
}
