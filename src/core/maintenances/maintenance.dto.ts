import { z } from "zod";
import { MAINTENANCE_SERVICES, MAINTENANCE_TYPES } from "./maintenance.entity";
import { MAINTENANCE_PAID_BY } from "./maintenance-payer";

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v && v.length ? v : null));

export const createMaintenanceSchema = z.object({
  vehicleId: z.string().min(1, "Veículo é obrigatório"),
  rentalId: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length ? v : null)),
  type: z.enum(MAINTENANCE_TYPES, {
    errorMap: () => ({ message: "Tipo inválido" }),
  }),
  performedAt: z.coerce.date({ invalid_type_error: "Data inválida" }),
  services: z.array(z.enum(MAINTENANCE_SERVICES)).default([]),
  serviceDetails: z
    .record(z.string())
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  // Optional since 29/12/2026 (the team's call; it was required from 01/12):
  // better a record without the km than none. A km that comes must be valid.
  mileage: z.coerce
    .number({ invalid_type_error: "Quilometragem inválida" })
    .int("Quilometragem inválida")
    .min(1, "Confira o km do painel")
    .max(9_999_999, "Quilometragem inválida")
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  cost: z
    .number()
    .min(0, "Valor inválido")
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  provider: optText(160),
  description: optText(2000),
  performedByUserId: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  performedByCustomerId: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  // Who paid the shop. Every creation path sets it; absent = COMPANY (the
  // staff screen's default) — never guessed from who registered.
  paidBy: z
    .enum(MAINTENANCE_PAID_BY, { errorMap: () => ({ message: "Quem pagou inválido" }) })
    .optional()
    .transform((v) => v ?? "COMPANY"),
});

export type CreateMaintenanceInput = z.input<typeof createMaintenanceSchema>;

// Editing never moves a maintenance to another vehicle or changes who
// registered it. The rental (= the customer) may be set/changed/cleared, but
// only to a rental of the same vehicle; undefined keeps the current one.
export const updateMaintenanceSchema = createMaintenanceSchema
  .omit({
    vehicleId: true,
    rentalId: true,
    performedByUserId: true,
    performedByCustomerId: true,
    paidBy: true,
  })
  .extend({
    /** undefined = keeps who paid. */
    paidBy: z
      .enum(MAINTENANCE_PAID_BY, { errorMap: () => ({ message: "Quem pagou inválido" }) })
      .optional(),
    rentalId: z
      .string()
      .nullable()
      .optional()
      .transform((v) => (v === undefined ? undefined : v && v.length ? v : null)),
  });

export type UpdateMaintenanceInput = z.input<typeof updateMaintenanceSchema>;
