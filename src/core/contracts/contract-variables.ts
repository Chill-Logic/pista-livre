import { DEFAULT_NATIONALITY } from "../customers/customer.entity";
import type { Customer } from "../customers/customer.entity";
import type { InspectionPolicy } from "../inspections/inspection.entity";
import type { Rental } from "../rentals/rental.entity";
import type { Vehicle } from "../vehicles/vehicle.entity";
import type { CompanyVars } from "./company-vars";
import type { CatalogDef } from "./variable-catalog";
import type { ContractVariableRows } from "./variable-source.port";
import {
  CONTRACT_PAYMENT_METHODS,
  CONTRACT_RENT_BILLING_TIMINGS,
  longDate,
  money,
  short,
  weekday,
} from "./variable-format";

export interface ContractVariableContext {
  rental: Rental;
  customer: Customer;
  vehicle: Vehicle;
  policy: InspectionPolicy;
  company: CompanyVars;
  /** Raw rows backing the auto tier (see variable-source.port). */
  rows: ContractVariableRows;
}

interface FormattedInstallment {
  label: string;
  amount: string;
  dueDate: string;
  description: string;
}

/** Caução installments, pre-formatted for `{{#each caution.installments}}`. */
function installments(rental: Rental): FormattedInstallment[] {
  return (rental.cautionInstallments ?? []).map((it) => ({
    label: it.label,
    amount: money(it.amount),
    dueDate: short(it.dueDate),
    description: it.description ?? "",
  }));
}

/**
 * Contract variable catalog. The curated tier reproduces, key for key, what
 * templates in the database already reference — renaming or reformatting any of
 * these silently changes contracts that were already issued.
 */
export const CONTRACT_CATALOG: CatalogDef<ContractVariableContext> = {
  slots: [
    {
      key: "caucaoClause",
      label: "Cláusula de caução",
      description:
        "Substituído pela cláusula do tipo de caução da locação. Use no corpo, uma vez.",
    },
  ],
  namespaces: [
    {
      key: "customer",
      label: "Cliente (locatário)",
      model: "Customer",
      raw: (c) => c.rows.customer,
      curated: [
        {
          key: "name",
          label: "Nome",
          kind: "text",
          resolve: (c) => c.customer.name,
        },
        {
          key: "cpf",
          label: "CPF",
          description: "CPF do locatário, como cadastrado.",
          example: "123.456.789-09",
          kind: "text",
          replaces: ["document"],
          resolve: (c) => c.customer.document,
        },
        {
          key: "rg",
          label: "RG",
          kind: "text",
          resolve: (c) => c.customer.rg ?? "",
        },
        {
          key: "nationality",
          label: "Nacionalidade",
          description: `Assume "${DEFAULT_NATIONALITY}" quando não preenchida.`,
          kind: "text",
          resolve: (c) => c.customer.nationality ?? DEFAULT_NATIONALITY,
        },
        {
          key: "maritalStatus",
          label: "Estado civil",
          kind: "text",
          resolve: (c) => c.customer.maritalStatus ?? "",
        },
        {
          key: "profession",
          label: "Profissão",
          kind: "text",
          resolve: (c) => c.customer.profession ?? "",
        },
        {
          key: "cnh",
          label: "CNH",
          description: "Número da habilitação.",
          kind: "text",
          replaces: ["driverLicense"],
          resolve: (c) => c.customer.driverLicense ?? "",
        },
        {
          key: "cnhIssuedAt",
          label: "CNH — emissão",
          kind: "date",
          replaces: ["driverLicenseIssuedAt"],
          resolve: (c) => short(c.customer.driverLicenseIssuedAt),
        },
        {
          key: "cnhValidUntil",
          label: "CNH — validade",
          kind: "date",
          replaces: ["driverLicenseValidUntil"],
          resolve: (c) => short(c.customer.driverLicenseValidUntil),
        },
        {
          key: "address",
          label: "Endereço",
          description: "Logradouro, número, complemento e bairro, já montados.",
          example: "Rua das Flores, nº 10, apto 2, Centro",
          kind: "text",
          replaces: [
            "addressLine",
            "addressNumber",
            "complement",
            "neighborhood",
          ],
          resolve: (c) =>
            [
              c.customer.addressLine,
              c.customer.addressNumber ? `nº ${c.customer.addressNumber}` : null,
              c.customer.complement,
              c.customer.neighborhood,
            ]
              .filter(Boolean)
              .join(", "),
        },
        {
          key: "city",
          label: "Cidade",
          kind: "text",
          resolve: (c) => c.customer.city ?? "",
        },
        {
          key: "state",
          label: "Estado",
          kind: "text",
          resolve: (c) => c.customer.state ?? "",
        },
        {
          key: "zip",
          label: "CEP",
          kind: "text",
          resolve: (c) => c.customer.zip ?? "",
        },
        {
          key: "phone",
          label: "Telefone",
          kind: "text",
          resolve: (c) => c.customer.phone,
        },
        {
          key: "email",
          label: "E-mail",
          kind: "text",
          resolve: (c) => c.customer.email,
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
          description: "Marca e modelo juntos.",
          example: "Honda CG 160",
          kind: "text",
          resolve: (c) => `${c.vehicle.brand.name} ${c.vehicle.model.name}`,
        },
        {
          key: "year",
          label: "Ano",
          kind: "text",
          resolve: (c) => String(c.vehicle.year),
        },
        {
          key: "color",
          label: "Cor",
          kind: "text",
          resolve: (c) => c.vehicle.color ?? "",
        },
        {
          key: "plate",
          label: "Placa",
          kind: "text",
          resolve: (c) => c.vehicle.plate,
        },
        {
          key: "renavam",
          label: "Renavam",
          kind: "text",
          resolve: (c) => c.vehicle.renavam,
        },
        {
          key: "chassis",
          label: "Chassi",
          kind: "text",
          resolve: (c) => c.vehicle.chassis,
        },
      ],
    },
    {
      key: "rental",
      label: "Locação",
      model: "Rental",
      raw: (c) => c.rows.rental,
      // The caução columns live on `rentals` but are published as `caution.*`.
      suppressRaw: [
        "cautionType",
        "cautionTotal",
        "cautionInstallmentValue",
        "cautionWeekday",
      ],
      curated: [
        {
          key: "startDate",
          label: "Início da locação",
          kind: "date",
          resolve: (c) => short(c.rental.startDate),
        },
        {
          key: "weeklyRate",
          label: "Valor do aluguel",
          description: "Valor da locação já em reais (a periodicidade é a da locação).",
          example: "R$ 250,00",
          kind: "money",
          replaces: ["rate"],
          resolve: (c) => money(c.rental.rate),
        },
        {
          key: "paymentDayName",
          label: "Dia da cobrança",
          example: "segunda-feira",
          kind: "text",
          replaces: ["paymentWeekday"],
          resolve: (c) => weekday(c.rental.paymentWeekday),
        },
        {
          key: "paymentMethod",
          label: "Forma de pagamento",
          example: "boleto",
          kind: "text",
          resolve: (c) =>
            c.rental.paymentMethod
              ? (CONTRACT_PAYMENT_METHODS[c.rental.paymentMethod] ??
                c.rental.paymentMethod)
              : "",
        },
        {
          key: "billingTiming",
          label: "Momento da cobrança",
          example: "ao final de cada ciclo (pós-pago)",
          kind: "text",
          replaces: ["rentBillingTiming"],
          resolve: (c) =>
            CONTRACT_RENT_BILLING_TIMINGS[c.rental.rentBillingTiming] ??
            c.rental.rentBillingTiming,
        },
        {
          key: "signaturePlaceDate",
          label: "Local e data da assinatura",
          description: "Cidade da locadora + a data de hoje, em texto.",
          example: "Rio de Janeiro, 7 de setembro de 2026",
          kind: "text",
          resolve: (c) => `${c.company.city}, ${longDate()}`,
        },
      ],
    },
    {
      key: "caution",
      label: "Caução",
      curated: [
        {
          key: "total",
          label: "Total da caução",
          kind: "money",
          resolve: (c) => money(c.rental.cautionTotal),
        },
        {
          key: "weeklyInstallment",
          label: "Valor da parcela",
          kind: "money",
          resolve: (c) => money(c.rental.cautionInstallmentValue),
        },
        {
          key: "weekday",
          label: "Dia da parcela",
          kind: "text",
          resolve: (c) => weekday(c.rental.cautionWeekday),
        },
        {
          key: "installments",
          label: "Parcelas (lista)",
          description:
            "Lista para {{#each caution.installments}}; cada item tem label, amount, dueDate e description.",
          kind: "list",
          item: [
            { key: "label", label: "Descrição da parcela", kind: "text" },
            { key: "amount", label: "Valor da parcela", kind: "money" },
            { key: "dueDate", label: "Vencimento da parcela", kind: "date" },
            {
              key: "description",
              label: "Observação da parcela",
              description: "Pode vir vazia — combine com {{#if}}.",
              kind: "text",
            },
          ],
          resolve: (c) => installments(c.rental),
        },
        {
          key: "installmentCount",
          label: "Quantidade de parcelas",
          kind: "number",
          resolve: (c) => installments(c.rental).length,
        },
        {
          key: "firstInstallmentAmount",
          label: "Valor da 1ª parcela",
          kind: "money",
          resolve: (c) => installments(c.rental)[0]?.amount ?? "",
        },
        {
          key: "lastDueDate",
          label: "Vencimento da última parcela",
          kind: "date",
          resolve: (c) => installments(c.rental).at(-1)?.dueDate ?? "",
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
        {
          key: "zip",
          label: "CEP",
          kind: "text",
          resolve: (c) => c.company.zip,
        },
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
    {
      key: "policy",
      label: "Política de vistoria",
      model: "InspectionPolicy",
      raw: (c) => c.rows.policy,
      curated: [
        {
          key: "fullEveryDays",
          label: "Vistoria completa a cada (dias)",
          kind: "number",
          resolve: (c) => String(c.policy.fullEveryDays),
        },
        {
          key: "kmEveryDays",
          label: "Leitura de km a cada (dias)",
          kind: "number",
          resolve: (c) => String(c.policy.kmEveryDays),
        },
        {
          key: "kmEveryKm",
          label: "Leitura de km a cada (km)",
          kind: "number",
          resolve: (c) => String(c.policy.kmEveryKm),
        },
      ],
    },
  ],
};
