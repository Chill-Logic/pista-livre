import { z } from "zod";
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
  }));

export type SupplierInput = z.input<typeof supplierSchema>;
