import { z } from "zod";
import { RATE_PERIODS } from "../vehicles/vehicle.entity";

export const planSchema = z.object({
  name: z.string().trim().min(2, "Dê um nome ao plano").max(80),
  description: z
    .string()
    .trim()
    .max(240)
    .optional()
    .transform((v) => (v && v.length ? v : null)),
  rate: z.coerce.number().positive("Informe o valor do plano"),
  ratePeriod: z.enum(RATE_PERIODS),
  durationMonths: z
    .union([z.string(), z.number()])
    .optional()
    .nullable()
    .transform((v) => (v === null || v === undefined || v === "" ? null : Number(v)))
    .refine(
      (v) => v === null || (Number.isInteger(v) && v > 0 && v <= 120),
      "Duração inválida (1 a 120 meses)",
    ),
  renewable: z.coerce.boolean().default(false),
  noFidelity: z.coerce.boolean().default(false),
  ownershipAtEnd: z.coerce.boolean().default(false),
  highlights: z.array(z.string().trim().max(160)).max(12).default([]),
  active: z.coerce.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
});

export type PlanInput = z.input<typeof planSchema>;
export type PlanData = z.output<typeof planSchema>;
