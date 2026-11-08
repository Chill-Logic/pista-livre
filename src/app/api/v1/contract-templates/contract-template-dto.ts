import type { ContractTemplate } from "@/core/contracts/contract.entity";
import type { CreateContractTemplateInput } from "@/core/contracts/contract-template.dto";

export function toContractTemplateDetailDto(t: ContractTemplate) {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    version: t.version,
    active: t.active,
    bodyHtml: t.bodyHtml,
    caucaoClauses: t.caucaoClauses,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/** JSON body → the core input (missing clauses = "", like an empty editor). */
export function readTemplateBody(body: Record<string, unknown>): CreateContractTemplateInput {
  const clauses = (body.caucaoClauses ?? {}) as Record<string, unknown>;
  const clause = (k: string) => (typeof clauses[k] === "string" ? (clauses[k] as string) : "");
  return {
    name: body.name == null ? "" : String(body.name),
    bodyHtml: typeof body.bodyHtml === "string" ? body.bodyHtml : "",
    caucaoClauses: {
      FIXED: clause("FIXED"),
      WEEKLY: clause("WEEKLY"),
      INSTALLMENTS: clause("INSTALLMENTS"),
    },
    active: typeof body.active === "boolean" ? body.active : true,
  };
}
