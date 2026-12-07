import { DEFAULT_NATIONALITY } from "../customers/customer.entity";
import type { Customer } from "../customers/customer.entity";
import type { InspectionPolicy } from "../inspections/inspection.entity";
import { DEFAULT_FINE_PERCENT, DEFAULT_INTEREST_PERCENT } from "../payments/payment.entity";
import type { AdditionalDriver, Rental } from "../rentals/rental.entity";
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
  /** Condutores adicionais (devedores solidários), na ordem de inclusão. */
  drivers?: { driver: AdditionalDriver; customer: Customer }[];
}

/** Endereço completo numa linha só: "Rua X, nº 10, Centro, Niterói/RJ, CEP 24000-000". */
function fullAddress(c: Customer): string {
  const street = [c.addressLine, c.addressNumber ? `nº ${c.addressNumber}` : null, c.complement, c.neighborhood]
    .filter(Boolean)
    .join(", ");
  const city = [c.city, c.state].filter(Boolean).join("/");
  return [street, city, c.zip ? `CEP ${c.zip}` : null].filter(Boolean).join(", ");
}

/** Condutores adicionais, pré-formatados para `{{#each additionalDrivers.list}}`. */
function drivers(c: ContractVariableContext) {
  return (c.drivers ?? []).map(({ driver, customer }) => ({
    name: customer.name,
    nationality: customer.nationality ?? DEFAULT_NATIONALITY,
    maritalStatus: customer.maritalStatus ?? "",
    profession: customer.profession ?? "",
    cpf: customer.document,
    rg: customer.rg ?? "",
    cnh: customer.driverLicense ?? "",
    cnhValidUntil: short(customer.driverLicenseValidUntil),
    address: fullAddress(customer),
    phone: customer.phone,
    email: customer.email,
    startsAt: short(driver.startsAt),
    fee: driver.feeStatus === "WAIVED" ? "R$ 0,00 (dispensada)" : money(driver.feeAmount),
  }));
}

interface FormattedInstallment {
  label: string;
  amount: string;
  dueDate: string;
  description: string;
}

/** The rate's period, in the contract's words. */
const RATE_PERIOD_TEXT: Record<string, string> = {
  DAILY: "por dia",
  WEEKLY: "por semana",
  MONTHLY: "por mês",
  YEARLY: "por ano",
};

const CYCLE_ADJECTIVE: Record<string, string> = {
  DAILY: "diário",
  WEEKLY: "semanal",
  MONTHLY: "mensal",
  YEARLY: "anual",
};

/** "com vencimento mensal" / "com vencimento semanal, toda segunda-feira". */
export function dueText(rental: Pick<Rental, "ratePeriod" | "paymentWeekday">): string {
  const adjective = CYCLE_ADJECTIVE[rental.ratePeriod] ?? "";
  const day = rental.ratePeriod === "WEEKLY" ? weekday(rental.paymentWeekday) : "";
  if (!day) return `com vencimento ${adjective}`.trim();
  // Saturday and Sunday are masculine in Portuguese.
  const every = /^(sábado|domingo)/i.test(day) ? "todo" : "toda";
  return `com vencimento ${adjective}, ${every} ${day}`;
}

/** Clause 2.1: a fixed term when the rental has an end date, open-ended otherwise. */
export function termClause(rental: Pick<Rental, "startDate" | "endDate">): string {
  if (rental.endDate) {
    return `O prazo da locação é de ${short(rental.startDate)} a ${short(rental.endDate)}.`;
  }
  return "O prazo é de no mínimo 30 (trinta) dias, renovando-se automaticamente por períodos iguais enquanto nenhuma das partes se manifestar em contrário.";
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
          // The key keeps its old name (saved templates use it); the value is
          // the rental's rate in WHATEVER period it has — pair it with
          // ratePeriodText, never with a hand-written "por semana".
          key: "weeklyRate",
          label: "Valor do aluguel",
          description: "Valor da locação em reais. Use junto com \"Período do valor\" (por semana, por mês…).",
          example: "R$ 250,00",
          kind: "money",
          replaces: ["rate"],
          resolve: (c) => money(c.rental.rate),
        },
        {
          key: "ratePeriodText",
          label: "Período do valor",
          description: "\"por dia\", \"por semana\", \"por mês\" ou \"por ano\", conforme a periodicidade da locação.",
          example: "por mês",
          kind: "text",
          replaces: ["ratePeriod"],
          resolve: (c) => RATE_PERIOD_TEXT[c.rental.ratePeriod] ?? "",
        },
        {
          key: "finePercent",
          label: "Multa por atraso",
          description: "A multa por atraso das cobranças (regra da casa), com o %. Use na cláusula de atraso.",
          example: "2%",
          kind: "text",
          resolve: () => `${String(DEFAULT_FINE_PERCENT).replace(".", ",")}%`,
        },
        {
          key: "interestPercent",
          label: "Juros ao mês",
          description: "Os juros de mora ao mês das cobranças (regra da casa), com o %. Escreva \"ao mês\" depois.",
          example: "1%",
          kind: "text",
          resolve: () => `${String(DEFAULT_INTEREST_PERCENT).replace(".", ",")}%`,
        },
        {
          key: "dueText",
          label: "Vencimento",
          description: "O vencimento conforme a periodicidade (e o dia da semana, no semanal).",
          example: "com vencimento semanal, toda segunda-feira",
          kind: "text",
          resolve: (c) => dueText(c.rental),
        },
        {
          key: "endDate",
          label: "Fim da locação",
          description: "Vazio quando a locação não tem data de fim.",
          kind: "date",
          resolve: (c) => (c.rental.endDate ? short(c.rental.endDate) : ""),
        },
        {
          key: "termClause",
          label: "Prazo da locação",
          description: "Com data de fim: de quando a quando. Sem: mínimo de 30 dias, renovando automaticamente.",
          example: "O prazo da locação é de 15/11/2026 a 15/03/2029.",
          kind: "text",
          resolve: (c) => termClause(c.rental),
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
          key: "customerPaysOil",
          label: "Cliente cuida do óleo",
          description:
            "\"sim\" quando a regra de manutenção da locação é \"cliente cuida do óleo\"; vazio quando a empresa arca. Use {{#if rental.customerPaysOil}}…{{else}}…{{/if}} na cláusula de manutenção — a revisão barra contrato que diga o contrário da regra.",
          example: "sim",
          kind: "text",
          resolve: (c) => (c.rental.maintenanceRule === "CUSTOMER_OIL" ? "sim" : ""),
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
      key: "additionalDrivers",
      label: "Condutores adicionais",
      curated: [
        {
          key: "list",
          label: "Condutores adicionais (lista)",
          description:
            "Lista para {{#each additionalDrivers.list}}; vazia quando a locação não tem condutor adicional — combine com {{#if additionalDrivers.list}}.",
          kind: "list",
          item: [
            { key: "name", label: "Nome", kind: "text" },
            { key: "nationality", label: "Nacionalidade", kind: "text" },
            { key: "maritalStatus", label: "Estado civil", kind: "text" },
            { key: "profession", label: "Profissão", kind: "text" },
            { key: "cpf", label: "CPF", kind: "text" },
            { key: "rg", label: "RG", kind: "text" },
            { key: "cnh", label: "CNH", kind: "text" },
            { key: "cnhValidUntil", label: "CNH — validade", kind: "date" },
            { key: "address", label: "Endereço completo", kind: "text" },
            { key: "phone", label: "Telefone", kind: "text" },
            { key: "email", label: "E-mail", kind: "text" },
            { key: "startsAt", label: "Início da inclusão", kind: "date" },
            { key: "fee", label: "Taxa de inclusão", kind: "money" },
          ],
          resolve: (c) => drivers(c),
        },
        {
          key: "count",
          label: "Quantidade de condutores adicionais",
          kind: "number",
          resolve: (c) => (c.drivers ?? []).length,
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
