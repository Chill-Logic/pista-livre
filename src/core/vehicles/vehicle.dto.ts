import { z } from "zod";
import { RATE_PERIODS, VEHICLE_STATUSES } from "./vehicle.entity";

const MIN_YEAR = 1900;
const MAX_YEAR = new Date().getFullYear() + 1;

// Brazilian VIN: 17 chars, alphanumeric excluding I, O and Q.
const chassisRegex = /^[A-HJ-NPR-Z0-9]{17}$/;

export const createVehicleSchema = z.object({
  plate: z
    .string({ required_error: "Placa é obrigatória" })
    .trim()
    .min(6, "Placa inválida")
    .max(8, "Placa inválida")
    .transform((v) => v.toUpperCase()),
  brand: z.string().trim().min(1, "Marca é obrigatória").max(60),
  model: z.string().trim().min(1, "Modelo é obrigatório").max(60),
  year: z.coerce
    .number({ invalid_type_error: "Ano inválido" })
    .int("Ano inválido")
    .min(MIN_YEAR, `Ano deve ser maior ou igual a ${MIN_YEAR}`)
    .max(MAX_YEAR, `Ano deve ser menor ou igual a ${MAX_YEAR}`),
  categoryId: z.string({ required_error: "Categoria é obrigatória" }).min(1, "Categoria é obrigatória"),
  color: z.string().trim().max(30).optional().nullable(),
  chassis: z
    .string({ required_error: "Chassi é obrigatório" })
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => chassisRegex.test(v), "Chassi inválido (17 caracteres)"),
  renavam: z
    .string({ required_error: "Renavam é obrigatório" })
    .trim()
    .refine((v) => /^\d{9,11}$/.test(v), "Renavam inválido (9 a 11 dígitos)"),
  rate: z.coerce
    .number({ invalid_type_error: "Valor inválido" })
    .positive("Valor deve ser maior que zero")
    .max(1_000_000, "Valor muito alto"),
  ratePeriod: z.enum(RATE_PERIODS, {
    errorMap: () => ({ message: "Período inválido" }),
  }),
  /** Titular (nome no documento) e proprietário: vazio = a empresa. */
  titleHolderPartnerId: z.string().trim().nullish().transform((v) => v || null),
  ownerPartnerId: z.string().trim().nullish().transform((v) => v || null),
  mileage: z.coerce
    .number({ invalid_type_error: "Quilometragem inválida" })
    .int("Quilometragem inválida")
    .min(0, "Quilometragem não pode ser negativa")
    .default(0),
});

export const updateVehicleStatusSchema = z.object({
  status: z.enum(VEHICLE_STATUSES),
});

export const listVehiclesSchema = z.object({
  status: z.enum(VEHICLE_STATUSES).optional(),
  rented: z.boolean().optional(),
  typeSlug: z.string().trim().max(40).optional(),
  /** "company" = the company's own; a partner id = owned by that partner. */
  owner: z.string().trim().max(60).optional(),
  search: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateVehicleInput = z.infer<typeof createVehicleSchema>;
export type UpdateVehicleStatusInput = z.infer<typeof updateVehicleStatusSchema>;
export type ListVehiclesInput = z.infer<typeof listVehiclesSchema>;
