import { z } from "zod";
import { SUPPLIER_SCOPES } from "./supplier.entity";

export const supplierSchema = z.object({
  name: z.string().trim().min(1, "Nome é obrigatório").max(160),
  scope: z.enum(SUPPLIER_SCOPES, {
    errorMap: () => ({ message: "Escopo inválido" }),
  }),
  monthlyAmount: z.coerce.number().min(0, "Valor inválido"),
  active: z.boolean().default(true),
});

export type SupplierInput = z.input<typeof supplierSchema>;
