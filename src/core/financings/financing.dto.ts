import { z } from "zod";

export const financingSchema = z.object({
  vehicleId: z.string().min(1, "Veículo é obrigatório"),
  label: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length ? v : null)),
  monthlyAmount: z.coerce.number().min(0, "Parcela inválida"),
  remainingInstallments: z.coerce
    .number()
    .int()
    .min(0, "Parcelas restantes inválidas"),
  active: z.boolean().default(true),
});

export type FinancingInput = z.input<typeof financingSchema>;

/** Editable fields (vehicle is immutable). */
export const updateFinancingSchema = financingSchema.omit({ vehicleId: true });
export type UpdateFinancingInput = z.input<typeof updateFinancingSchema>;
