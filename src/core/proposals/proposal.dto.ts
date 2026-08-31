import { z } from "zod";

const clauseSchema = z.object({
  key: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(120),
  html: z.string().trim().min(1),
});

export const createProposalTemplateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  bodyHtml: z.string().trim().min(1),
  clauses: z.array(clauseSchema).default([]),
  active: z.coerce.boolean().default(true),
});

export type CreateProposalTemplateInput = z.infer<
  typeof createProposalTemplateSchema
>;
