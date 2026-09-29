/**
 * Raw persistence rows behind the AUTO (schema-derived) document variables.
 *
 * Why not the domain entities: repositories map columns to entities EXPLICITLY,
 * so a brand-new column never reaches `Customer`/`Vehicle`/`Rental`. The catalog
 * would then advertise a variable that renders empty — the exact bug this whole
 * feature exists to kill. These rows come from the DB untouched (PII decrypted,
 * Decimal narrowed to number), so a new column resolves the moment it exists.
 */

export interface ContractVariableRows {
  rental: Record<string, unknown>;
  customer: Record<string, unknown>;
  vehicle: Record<string, unknown>;
  company: Record<string, unknown> | null;
  policy: Record<string, unknown> | null;
}

export interface ProposalVariableRows {
  /** null quando a proposta é avulsa (não há lead por trás). */
  lead: Record<string, unknown> | null;
  vehicle: Record<string, unknown> | null;
  company: Record<string, unknown> | null;
}

export interface DocumentVariableSource {
  contractRows(rentalId: string): Promise<ContractVariableRows>;
  proposalRows(
    leadId: string | null,
    vehicleId: string | null,
  ): Promise<ProposalVariableRows>;
}
