import { z } from "zod";
import { RATE_PERIODS } from "../vehicles/vehicle.entity";
import {
  CAUTION_TYPES,
  PAYMENT_METHODS,
  RENT_BILLING_TIMINGS,
  RENTAL_SOURCES,
  RENTAL_STATUSES,
} from "./rental.entity";

const optText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish() // accept null too — the actions send null for blank fields
    .transform((v) => (v && v.length ? v : null));

const blankToNull = (v: unknown) => (v === "" || v == null ? null : v);

const optDate = z.preprocess(blankToNull, z.coerce.date().nullable());
const optNumber = z.preprocess(blankToNull, z.coerce.number().nullable());
const optWeekday = z.preprocess(
  blankToNull,
  z.coerce.number().int().min(0).max(6).nullable(),
);
const optEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(blankToNull, z.enum(values).nullable());

const cautionInstallmentSchema = z.object({
  label: z.string().trim().min(1, "Descrição da parcela é obrigatória").max(60),
  amount: z.coerce.number().positive("Valor da parcela inválido"),
  dueDate: z.string().trim().min(1, "Vencimento é obrigatório"),
  description: z.string().trim().max(200).optional(),
});

const optInstallments = z.preprocess(
  (v) => (v == null || v === "" ? null : v),
  z.array(cautionInstallmentSchema).nullable(),
);

const rentalBase = z.object({
  customerId: z.string().min(1, "Cliente é obrigatório"),
  vehicleId: z.string().min(1, "Veículo é obrigatório"),
  startDate: z.coerce.date({ invalid_type_error: "Data de início inválida" }),
  endDate: optDate,
  rate: z.coerce
    .number({ invalid_type_error: "Valor inválido" })
    .positive("Valor deve ser maior que zero")
    .max(1_000_000, "Valor muito alto"),
  ratePeriod: z.enum(RATE_PERIODS).default("WEEKLY"),
  paymentMethod: optEnum(PAYMENT_METHODS),
  paymentWeekday: optWeekday,
  cautionType: optEnum(CAUTION_TYPES),
  cautionTotal: optNumber,
  cautionInstallmentValue: optNumber,
  cautionWeekday: optWeekday,
  cautionInstallments: optInstallments,
  // autoBillingEnabled is NOT set here — it's toggled by a dedicated action
  // (with a confirmation showing the next charge), never on create/edit.
  rentBillingTiming: z.enum(RENT_BILLING_TIMINGS).default("CYCLE_END"),
  notes: optText(),
});

export const createRentalSchema = rentalBase.extend({
  status: z.enum(RENTAL_STATUSES).default("DRAFT"),
  source: z.enum(RENTAL_SOURCES).default("SYSTEM"),
});

export const updateRentalSchema = rentalBase;

export const changeRentalStatusSchema = z.object({
  status: z.enum(RENTAL_STATUSES),
});

export const listRentalsSchema = z.object({
  status: z.enum(RENTAL_STATUSES).optional(),
  customerId: z.string().optional(),
  vehicleId: z.string().optional(),
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateRentalInput = z.infer<typeof createRentalSchema>;
export type UpdateRentalInput = z.infer<typeof updateRentalSchema>;
export type ChangeRentalStatusInput = z.infer<typeof changeRentalStatusSchema>;
export type ListRentalsInput = z.infer<typeof listRentalsSchema>;
