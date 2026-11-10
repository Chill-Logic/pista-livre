import { z } from "zod";
import { CURRENCIES, EXPENSE_PAYMENT_METHODS, usesCard } from "../shared/currency";
import { isMonthKey, monthStart } from "../shared/month";
import { SUPPLIER_BILLINGS, SUPPLIER_SCOPES } from "./supplier.entity";

const monthField = z
  .string()
  .nullable()
  .default(null)
  .refine((v) => v === null || isMonthKey(v), "Mês inválido");

export const supplierSchema = z
  .object({
    name: z.string().trim().min(1, "Nome é obrigatório").max(160),
    scope: z.enum(SUPPLIER_SCOPES, {
      errorMap: () => ({ message: "Escopo inválido" }),
    }),
    monthlyAmount: z.coerce.number().min(0, "Valor inválido"),
    active: z.boolean().default(true),
    billing: z
      .enum(SUPPLIER_BILLINGS, {
        errorMap: () => ({ message: "Forma de cobrança inválida" }),
      })
      .default("SINGLE"),
    dueDay: z
      .number({ invalid_type_error: "Dia inválido" })
      .int("Dia inválido")
      .min(1, "Dia inválido")
      .max(31, "Dia inválido")
      .nullable()
      .default(null),
    startsOn: monthField,
    endsOn: monthField,
    currency: z
      .enum(CURRENCIES, { errorMap: () => ({ message: "Moeda inválida" }) })
      .default("BRL"),
    paymentMethod: z
      .enum(EXPENSE_PAYMENT_METHODS, {
        errorMap: () => ({ message: "Forma de pagamento inválida" }),
      })
      .nullable()
      .default(null),
    paymentCardId: z
      .string()
      .trim()
      .nullable()
      .default(null)
      .transform((v) => v || null),
  })
  .refine((s) => !s.startsOn || !s.endsOn || s.endsOn >= s.startsOn, {
    message: "O fim vem antes do começo",
    path: ["endsOn"],
  })
  .transform((s) => ({
    ...s,
    // The company's cost is always one bill.
    billing: s.scope === "COMPANY" ? ("SINGLE" as const) : s.billing,
    startsOn: s.startsOn ? monthStart(s.startsOn) : null,
    endsOn: s.endsOn ? monthStart(s.endsOn) : null,
    // A card only means something when it's paid by card.
    paymentCardId: usesCard(s.paymentMethod) ? s.paymentCardId : null,
  }));

export type SupplierInput = z.input<typeof supplierSchema>;
