import type { CompanyVars } from "../contracts/company-vars";
import type { CatalogDef } from "../contracts/variable-catalog";
import type { ProposalVariableRows } from "../contracts/variable-source.port";
import {
  CONTRACT_RATE_PERIODS,
  longDate,
  money,
  short,
} from "../contracts/variable-format";
import type { Vehicle } from "../vehicles/vehicle.entity";
import type { ProposalInputs, ProposalRecipient } from "./proposal.entity";

export interface ProposalVariableContext {
  /** Quem recebe a proposta: o lead, ou o que foi digitado (proposta avulsa). */
  recipient: ProposalRecipient;
  vehicle: Vehicle | null;
  /** Latest km reading of the vehicle, if any. */
  mileage: number | null;
  /** Terms typed by the staff for this proposal. */
  inputs: ProposalInputs;
  company: CompanyVars;
  rows: ProposalVariableRows;
}

/**
 * Proposal ("minuta") variable catalog — the lean cousin of the contract's: no
 * Rental/Customer/CNH. `proposal.*` has no backing table (the terms are typed
 * per proposal), so it stays fully curated.
 *
 * The `lead.*` namespace keeps its name even for a standalone proposal (no
 * lead): renaming it would break every template already saved. Its curated
 * variables read the RECIPIENT, so they resolve either way; the auto (raw Lead
 * column) tier is the part that only fills in when there IS a lead.
 */
export const PROPOSAL_CATALOG: CatalogDef<ProposalVariableContext> = {
  slots: [
    {
      key: "clauses",
      label: "Cláusulas opcionais",
      description:
        "Substituído pelas cláusulas marcadas ao emitir a proposta. Use uma vez no corpo.",
    },
  ],
  namespaces: [
    {
      key: "lead",
      label: "Destinatário",
      model: "Lead",
      raw: (c) => c.rows.lead,
      curated: [
        {
          key: "name",
          label: "Nome",
          kind: "text",
          resolve: (c) => c.recipient.name,
        },
        {
          key: "phone",
          label: "Telefone",
          kind: "text",
          resolve: (c) => c.recipient.phone ?? "",
        },
        {
          key: "email",
          label: "E-mail",
          kind: "text",
          resolve: (c) => c.recipient.email ?? "",
        },
      ],
    },
    {
      key: "vehicle",
      label: "Veículo",
      model: "Vehicle",
      raw: (c) => c.rows.vehicle,
      curated: [
        {
          key: "brandModel",
          label: "Marca e modelo",
          example: "Honda CG 160",
          kind: "text",
          resolve: (c) =>
            c.vehicle ? `${c.vehicle.brand.name} ${c.vehicle.model.name}` : "",
        },
        {
          key: "year",
          label: "Ano",
          kind: "text",
          resolve: (c) => (c.vehicle ? String(c.vehicle.year) : ""),
        },
        {
          key: "color",
          label: "Cor",
          kind: "text",
          resolve: (c) => c.vehicle?.color ?? "",
        },
        {
          key: "plate",
          label: "Placa",
          kind: "text",
          resolve: (c) => c.vehicle?.plate ?? "",
        },
        {
          key: "km",
          label: "Quilometragem",
          description: "Leitura mais recente (vistoria ou manutenção).",
          example: "12.480 km",
          kind: "text",
          resolve: (c) =>
            c.mileage != null ? `${c.mileage.toLocaleString("pt-BR")} km` : "",
        },
      ],
    },
    {
      key: "proposal",
      label: "Proposta",
      curated: [
        {
          key: "rate",
          label: "Valor",
          kind: "money",
          resolve: (c) => money(c.inputs.rate),
        },
        {
          key: "ratePeriod",
          label: "Periodicidade",
          example: "semanal",
          kind: "text",
          resolve: (c) =>
            c.inputs.ratePeriod
              ? (CONTRACT_RATE_PERIODS[c.inputs.ratePeriod] ??
                c.inputs.ratePeriod)
              : "",
        },
        {
          key: "cautionTotal",
          label: "Total da caução",
          kind: "money",
          resolve: (c) => money(c.inputs.cautionTotal),
        },
        {
          key: "startDate",
          label: "Início previsto",
          kind: "date",
          resolve: (c) => short(c.inputs.startDate),
        },
        {
          key: "notes",
          label: "Observações",
          kind: "text",
          resolve: (c) => c.inputs.notes ?? "",
        },
        {
          key: "place",
          label: "Local e data",
          description: "Cidade da locadora + a data de hoje, em texto.",
          kind: "text",
          resolve: (c) => `${c.company.city}, ${longDate()}`,
        },
      ],
    },
    {
      key: "company",
      label: "Locadora",
      model: "Company",
      raw: (c) => c.rows.company,
      curated: [
        {
          key: "legalName",
          label: "Razão social",
          kind: "text",
          resolve: (c) => c.company.legalName,
        },
        {
          key: "cnpj",
          label: "CNPJ",
          kind: "text",
          replaces: ["document"],
          resolve: (c) => c.company.cnpj,
        },
        {
          key: "address",
          label: "Endereço",
          kind: "text",
          replaces: [
            "addressLine",
            "addressNumber",
            "complement",
            "neighborhood",
          ],
          resolve: (c) => c.company.address,
        },
        { key: "zip", label: "CEP", kind: "text", resolve: (c) => c.company.zip },
        {
          key: "representative",
          label: "Representante legal",
          kind: "text",
          resolve: (c) => c.company.representative,
        },
        {
          key: "city",
          label: "Cidade",
          kind: "text",
          resolve: (c) => c.company.city,
        },
      ],
    },
  ],
};
