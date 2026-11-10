import { z } from "zod";

const name = z
  .string({ required_error: "Nome é obrigatório" })
  .trim()
  .min(1, "Nome é obrigatório")
  .max(40, "Nome muito longo (até 40 caracteres)");

export const createCategorySchema = z.object({
  vehicleTypeId: z.string({ required_error: "Tipo é obrigatório" }).min(1, "Tipo é obrigatório"),
  name,
});

export const renameCategorySchema = z.object({ name });

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
