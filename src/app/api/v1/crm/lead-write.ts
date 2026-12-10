import { isTerminalLeadStatus, type Lead } from "@/core/crm/lead.entity";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";

/** The lead, refusing terminal ones (LOST/WON): those are history — reopen creates a copy. */
export async function openLeadOrFail(id: string): Promise<Lead> {
  const lead = await container.crm.getLead(id); // 404
  if (isTerminalLeadStatus(lead.status)) {
    throw new ValidationError(
      "Lead encerrado (ganho ou perdido) não muda mais — retome para criar uma nova tentativa",
    );
  }
  return lead;
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  return (await readJsonBody(req)) as Record<string, unknown>;
}

export function fieldError(field: string, message: string): never {
  throw new ValidationError(message, { [field]: message });
}
