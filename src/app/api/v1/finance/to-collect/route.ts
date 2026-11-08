import { NextResponse } from "next/server";
import { paymentAmounts } from "@/core/payments/payment.entity";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const DAY_MS = 86_400_000;

/**
 * GET /api/v1/finance/to-collect → the collection queue of the Financeiro:
 * what is due today AND what is overdue and still open (our charges only, no
 * excluded-from-metrics customers, overdue by DATE), grouped by due day — today
 * first, the oldest debt last. "Today" is Brasília's. Read-only.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const today = todayCalendarInBrasilia();
  const charges = await container.billing.listChargesToCollect();
  // Pix to pay (open Asaas charges only), fetched live like the rental's list.
  const pixById = new Map(
    await Promise.all(
      charges
        .filter((c) => c.payment.externalId)
        .map(async (c) => {
          const full = await container.billing.getCharge(c.payment.id).catch(() => null);
          return [c.payment.id, full?.pix ?? null] as const;
        }),
    ),
  );

  const groups = new Map<string, typeof charges>();
  for (const c of charges) {
    const key = c.payment.dueDate ? c.payment.dueDate.toISOString().slice(0, 10) : "";
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }

  const days = [...groups.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, items]) => {
      const rows = items.map((c) => ({
        id: c.payment.id,
        purpose: c.payment.purpose,
        label: c.payment.label,
        method: c.payment.method,
        status: c.payment.status,
        channel: c.payment.provider === "manual" ? "manual" : "asaas",
        dueDate: c.payment.dueDate,
        amounts: paymentAmounts(c.payment),
        invoiceUrl: c.payment.invoiceUrl,
        pix: pixById.get(c.payment.id) ?? null,
        customer: c.customerId ? { id: c.customerId, name: c.customerName } : null,
        rental: c.payment.rentalId
          ? { id: c.payment.rentalId, code: c.rentalCode }
          : null,
      }));
      return {
        /** yyyy-mm-dd (calendar). */
        dueDate: day || null,
        daysLate: day
          ? Math.max(0, Math.round((today.getTime() - Date.parse(day)) / DAY_MS))
          : 0,
        total: Math.round(rows.reduce((s, r) => s + r.amounts.amount, 0) * 100) / 100,
        items: rows,
      };
    });

  return NextResponse.json({
    total: Math.round(days.reduce((s, d) => s + d.total, 0) * 100) / 100,
    count: charges.length,
    days,
  });
});
