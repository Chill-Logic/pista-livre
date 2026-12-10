import { z } from "zod";

/** The expense form (create and edit). */
export const expenseBody = z.object({
  vehicleId: z.string().min(1, "Escolha o veículo"),
  rentalId: z.string().nullish(),
  description: z.string().trim().min(1, "Informe a descrição").max(200),
  amount: z.coerce.number().positive("Informe o valor pago"),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida"),
  notes: z.string().max(500).nullish(),
});

export const toExpenseInput = (b: z.infer<typeof expenseBody>) => ({
  vehicleId: b.vehicleId,
  rentalId: b.rentalId || null,
  description: b.description,
  amount: b.amount,
  paidAt: b.paidAt,
  notes: b.notes ?? null,
});
