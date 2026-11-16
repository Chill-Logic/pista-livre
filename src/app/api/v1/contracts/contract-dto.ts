import type { Contract } from "@/core/contracts/contract.entity";
import type { Document } from "@/core/documents/document.entity";
import { isCnhValid, type Customer } from "@/core/customers/customer.entity";
import { ConflictError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";

/** A generated contract as the SPA sees it (the frozen HTML stays server-side). */
export function toContractDto(
  c: Contract,
  doc: Document | undefined,
  /** userId → name, for "gerado e revisado por". */
  names: Map<string, string> = new Map(),
) {
  return {
    id: c.id,
    rentalId: c.rentalId,
    status: c.status,
    templateId: c.templateId,
    templateVersion: c.templateVersion,
    signedAt: c.signedAt,
    revokedAt: c.revokedAt,
    createdAt: c.createdAt,
    document: doc ? toDocumentDto(doc) : null,
    generatedBy: c.generatedByUserId ? (names.get(c.generatedByUserId) ?? null) : null,
    reviewedBy: c.reviewedByUserId ? (names.get(c.reviewedByUserId) ?? null) : null,
    reviewedAt: c.reviewedAt,
    reviewWarnings: c.reviewWarnings,
  };
}

/** Names of the people who generated/reviewed these contracts (missing user = skipped). */
export async function contractAuthorNames(
  contracts: Contract[],
  getName: (id: string) => Promise<string>,
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      contracts.flatMap((c) => [c.generatedByUserId, c.reviewedByUserId]).filter((v): v is string => Boolean(v)),
    ),
  ];
  const entries = await Promise.all(
    ids.map(async (id) => [id, await getName(id).catch(() => "")] as const),
  );
  return new Map(entries.filter(([, name]) => name));
}

export function cnhDto(c: Customer) {
  return {
    ok: isCnhValid(c),
    number: c.driverLicense,
    issuedAt: c.driverLicenseIssuedAt,
    validUntil: c.driverLicenseValidUntil,
  };
}

/**
 * The rental a contract can be generated for: exists (404), isn't retroactive
 * (MANUAL — its contract was signed outside and goes in as a document → 409)
 * and its customer has a VALID CNH (422 `fields.cnh` — capture it first with
 * PUT /customers/:id/cnh). Same gates as the gestão's "Gerar contrato".
 */
export async function contractableRental(rentalId: string) {
  const rental = await container.rentals.getById(rentalId);
  if (rental.source === "MANUAL") {
    throw new ConflictError("Locação retroativa — anexe o contrato assinado em Documentos.");
  }
  const customer = await container.customers.getById(rental.customer.id);
  if (!isCnhValid(customer)) {
    const m = customer.driverLicense
      ? "A CNH do cliente está vencida — atualize antes de gerar o contrato"
      : "Informe a CNH do cliente antes de gerar o contrato";
    throw new ValidationError(m, { cnh: m });
  }
  return { rental, customer };
}
