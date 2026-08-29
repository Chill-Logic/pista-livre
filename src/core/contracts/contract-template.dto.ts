import { z } from "zod";

// One clause per CautionType. Empty strings are allowed (not every template
// needs every variant), but the keys are fixed.
const caucaoClausesSchema = z.object({
  FIXED: z.string().default(""),
  WEEKLY: z.string().default(""),
  INSTALLMENTS: z.string().default(""),
});

export const createContractTemplateSchema = z.object({
  name: z.string().trim().min(1, "Nome é obrigatório").max(120),
  bodyHtml: z.string().min(1, "O corpo do contrato é obrigatório"),
  caucaoClauses: caucaoClausesSchema,
  active: z.coerce.boolean().default(true),
});

export type CreateContractTemplateInput = z.infer<
  typeof createContractTemplateSchema
>;
