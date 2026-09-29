import { Prisma, type PrismaClient } from "@prisma/client";
import { NotFoundError } from "@/core/shared/errors";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import type {
  ContractVariableRows,
  DocumentVariableSource,
  ProposalVariableRows,
} from "@/core/contracts/variable-source.port";
import { CUSTOMER_PII_FIELDS } from "./prisma-customer.repository";

/**
 * Raw rows for the auto-derived document variables. Reads columns as they are
 * in the database (no entity mapping in between) precisely so a column added to
 * the schema resolves without touching any code — see variable-source.port.
 */

/** Decimal → number; everything else passes through (Date stays a Date). */
function plain(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] =
      value instanceof Prisma.Decimal ? value.toNumber() : value;
  }
  return out;
}

/** Same treatment the customer repository gives entities, on the raw row. */
function decryptCustomer(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out = plain(row);
  out.document = fieldCipher.decrypt(out.document as string | null);
  for (const field of CUSTOMER_PII_FIELDS) {
    out[field] = fieldCipher.decrypt(out[field] as string | null);
  }
  return out;
}

export class PrismaVariableSource implements DocumentVariableSource {
  constructor(private readonly prisma: PrismaClient) {}

  async contractRows(rentalId: string): Promise<ContractVariableRows> {
    const rental = await this.prisma.rental.findUnique({
      where: { id: rentalId },
      include: { customer: true, vehicle: true },
    });
    if (!rental) throw new NotFoundError("Rental", rentalId);

    const [company, policy] = await Promise.all([
      this.prisma.company.findFirst(),
      this.prisma.inspectionPolicy.findFirst(),
    ]);

    const { customer, vehicle, ...row } = rental;
    return {
      rental: plain(row),
      customer: decryptCustomer(customer),
      vehicle: plain(vehicle),
      company: company ? plain(company) : null,
      policy: policy ? plain(policy) : null,
    };
  }

  async proposalRows(
    leadId: string | null,
    vehicleId: string | null,
  ): Promise<ProposalVariableRows> {
    const [lead, vehicle, company] = await Promise.all([
      leadId
        ? this.prisma.lead.findUnique({ where: { id: leadId } })
        : Promise.resolve(null),
      vehicleId
        ? this.prisma.vehicle.findUnique({ where: { id: vehicleId } })
        : Promise.resolve(null),
      this.prisma.company.findFirst(),
    ]);
    // Proposta avulsa não tem lead: as variáveis AUTO de coluna do Lead saem
    // vazias (as curadas vêm do destinatário digitado).
    if (leadId && !lead) throw new NotFoundError("Lead", leadId);

    return {
      lead: lead ? plain(lead) : null,
      vehicle: vehicle ? plain(vehicle) : null,
      company: company ? plain(company) : null,
    };
  }
}
