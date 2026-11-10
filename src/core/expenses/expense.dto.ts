import { z } from "zod";
import { CURRENCIES, EXPENSE_PAYMENT_METHODS, usesCard } from "../shared/currency";
import { isMonthKey } from "../shared/month";
import { EXPENSE_STATUSES } from "./expense.entity";

const optId = z
  .string()
  .trim()
  .nullable()
  .default(null)
  .transform((v) => v || null);

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, "Texto longo demais")
    .nullable()
    .default(null)
    .transform((v) => v || null);

/** Body of POST/PUT /expenses, as the API reads it. */
export const expenseSchema = z
  .object({
    supplierId: optId,
    vehicleId: optId,
    month: z.string().refine(isMonthKey, "Mês inválido"),
    description: optText(200),
    amount: z.coerce
      .number({ invalid_type_error: "Valor inválido" })
      .finite("Valor inválido")
      .min(0, "Valor inválido"),
    status: z.enum(EXPENSE_STATUSES, {
      errorMap: () => ({ message: "Situação inválida" }),
    }),
    paidAt: z
      .string()
      .nullable()
      .default(null)
      .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Data inválida"),
    notes: optText(2000),
    /** Fixed cost: ignored (the record takes the cost's currency). */
    currency: z
      .enum(CURRENCIES, { errorMap: () => ({ message: "Moeda inválida" }) })
      .default("BRL"),
    /** The value in `currency` (required when it isn't BRL). */
    foreignAmount: z.coerce
      .number({ invalid_type_error: "Valor inválido" })
      .finite("Valor inválido")
      .min(0, "Valor inválido")
      .nullable()
      .default(null),
    paymentMethod: z
      .enum(EXPENSE_PAYMENT_METHODS, {
        errorMap: () => ({ message: "Forma de pagamento inválida" }),
      })
      .nullable()
      .default(null),
    paymentCardId: optId,
  })
  .superRefine((e, ctx) => {
    if (e.status === "PAID" && !e.paidAt) {
      ctx.addIssue({ code: "custom", path: ["paidAt"], message: "Informe o dia do pagamento" });
    }
    if (!e.supplierId && !e.description) {
      ctx.addIssue({ code: "custom", path: ["description"], message: "Diga o que foi a despesa" });
    }
  })
  .transform((e) => ({
    ...e,
    paymentCardId: usesCard(e.paymentMethod) ? e.paymentCardId : null,
    // Only a paid expense has a payment day.
    paidAt: e.status === "PAID" && e.paidAt ? new Date(`${e.paidAt}T00:00:00Z`) : null,
  }));

export type ExpenseInput = z.input<typeof expenseSchema>;
export type ExpenseValues = z.output<typeof expenseSchema>;
