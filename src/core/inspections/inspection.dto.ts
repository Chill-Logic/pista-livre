import { z } from "zod";
import { INSPECTION_ITEM_KINDS } from "./inspection.entity";

export const createRequirementSchema = z.object({
  vehicleTypeId: z.string().min(1, "Tipo de veículo é obrigatório"),
  kind: z.enum(INSPECTION_ITEM_KINDS).default("PHOTO"),
  label: z.string().trim().min(1, "Rótulo é obrigatório").max(80),
  required: z.coerce.boolean().default(true),
  position: z.coerce.number().int().min(0).default(0),
});

export const updateInspectionPolicySchema = z.object({
  fullEveryDays: z.coerce.number().int().min(1).max(365),
  kmEveryDays: z.coerce.number().int().min(1).max(365),
  kmEveryKm: z.coerce.number().int().min(1).max(1_000_000),
  kmOnMaintenance: z.coerce.boolean().default(true),
});

export type CreateRequirementInput = z.infer<typeof createRequirementSchema>;
export type UpdateInspectionPolicyInput = z.infer<
  typeof updateInspectionPolicySchema
>;
