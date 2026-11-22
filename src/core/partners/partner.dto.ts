import { z } from "zod";
import { isValidCnpj, normalizeCnpj } from "../shared/cnpj";
import { isValidCpf, onlyDigits } from "../shared/cpf";
import {
  PARTNER_CONTRACT_STATUSES,
  PARTNER_COST_PAYERS,
  PARTNER_COSTS,
  PARTNER_PAYOUT_FREQUENCIES,
  PARTNER_MAINTENANCE_MODES,
  PARTNER_PAYOUT_MODES,
  RENTER_PAYABLE_COSTS,
  PARTNER_CONTRACT_TYPES,
  PARTNER_CONTRIBUTION_TYPES,
  PARTNER_DOCUMENT_TYPES,
  PARTNER_SHARE_BASES,
} from "./partner.entity";

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const percent = z.coerce.number().min(0, "Percentual inválido").max(100, "Percentual inválido").nullish();
const money = z.coerce.number().min(0, "Valor inválido").nullish();
const payer = z.enum(PARTNER_COST_PAYERS, { errorMap: () => ({ message: "Escolha quem paga" }) });

/** A person (CPF) or a company (CNPJ): the document is checked by its type. */
export const partnerSchema = z
  .object({
    name: z.string().trim().min(2, "Informe o nome").max(160),
    tradeName: optionalText(160),
    documentType: z.enum(PARTNER_DOCUMENT_TYPES, { errorMap: () => ({ message: "Escolha CPF ou CNPJ" }) }),
    document: z.string().trim().min(1, "Informe o documento"),
    email: z.string().trim().toLowerCase().email("E-mail inválido").max(160),
    phone: optionalText(20),
    pixKey: optionalText(140),
    notes: optionalText(2000),
    active: z.boolean().default(true),
  })
  .transform((p, ctx) => {
    const document = p.documentType === "CPF" ? onlyDigits(p.document) : normalizeCnpj(p.document);
    const valid = p.documentType === "CPF" ? isValidCpf(document) : isValidCnpj(document);
    if (!valid) {
      ctx.addIssue({ code: "custom", path: ["document"], message: `${p.documentType} inválido` });
      return z.NEVER;
    }
    return {
      ...p,
      document,
      phone: p.phone ? onlyDigits(p.phone) || null : null,
      // A person has no trade name.
      tradeName: p.documentType === "CNPJ" ? p.tradeName : null,
    };
  });
export type PartnerInput = z.input<typeof partnerSchema>;
export type PartnerData = z.output<typeof partnerSchema>;

export const partnerPasswordSchema = z.object({
  password: z.string().min(8, "A senha precisa de pelo menos 8 caracteres").max(200),
});

/**
 * The contract's terms. Investment: contribution (assets or cash) and the
 * partner's share (base + %). Management: the company's fee (% and/or fixed).
 */
export const partnerContractSchema = z
  .object({
    type: z.enum(PARTNER_CONTRACT_TYPES, { errorMap: () => ({ message: "Escolha o tipo do contrato" }) }),
    status: z.enum(PARTNER_CONTRACT_STATUSES).default("DRAFT"),
    contributionType: z.enum(PARTNER_CONTRIBUTION_TYPES).nullish(),
    contributionAmount: money,
    contributionDate: isoDay.nullish(),
    shareBase: z.enum(PARTNER_SHARE_BASES).nullish(),
    sharePercent: percent,
    adminFeePercent: percent,
    adminFeeFixed: money,
    payoutMode: z.enum(PARTNER_PAYOUT_MODES).default("SHARE"),
    fixedPayout: money,
    maintenanceFeePercent: percent,
    maintenanceMode: z.enum(PARTNER_MAINTENANCE_MODES).nullish(),
    payoutFrequency: z.enum(PARTNER_PAYOUT_FREQUENCIES).default("MONTHLY"),
    payoutDay: z.coerce.number().int().min(1, "Dia inválido").max(31, "Dia inválido").nullish(),
    payoutWeekday: z.coerce.number().int().min(0, "Dia inválido").max(6, "Dia inválido").nullish(),
    costs: z
      .object({
        maintenance: payer,
        insurance: payer,
        tracker: payer,
        taxes: payer,
        fines: payer,
      })
      .partial()
      .default({}),
    startDate: isoDay,
    endDate: isoDay.nullish(),
    notes: optionalText(4000),
  })
  .superRefine((c, ctx) => {
    // On PROFIT the costs come out before the split: none is the partner's alone.
    if (c.type === "INVESTMENT" && c.shareBase === "PROFIT") {
      for (const [cost, who] of Object.entries(c.costs)) {
        if (who === "PARTNER") {
          ctx.addIssue({ code: "custom", path: ["costs", cost], message: "No lucro, as despesas saem antes da divisão" });
        }
      }
    }
    for (const [cost, who] of Object.entries(c.costs)) {
      if (who === "RENTER" && !RENTER_PAYABLE_COSTS.includes(cost as (typeof PARTNER_COSTS)[number])) {
        ctx.addIssue({ code: "custom", path: ["costs", cost], message: "O locatário não arca com esta despesa" });
      }
    }
    if (c.endDate && c.endDate < c.startDate) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "O fim vem antes do início" });
    }
    if (c.type === "INVESTMENT") {
      if (!c.contributionType) ctx.addIssue({ code: "custom", path: ["contributionType"], message: "Escolha o tipo de aporte" });
      if (c.contributionType === "CASH" && !c.contributionAmount) {
        ctx.addIssue({ code: "custom", path: ["contributionAmount"], message: "Informe o valor do aporte" });
      }
    }
    if (c.payoutMode === "FIXED") {
      if (!c.fixedPayout) {
        ctx.addIssue({ code: "custom", path: ["fixedPayout"], message: "Informe o repasse por veículo" });
      }
    } else if (c.type === "INVESTMENT") {
      if (!c.shareBase) ctx.addIssue({ code: "custom", path: ["shareBase"], message: "Escolha a base" });
      if (c.sharePercent == null) ctx.addIssue({ code: "custom", path: ["sharePercent"], message: "Informe o percentual" });
    } else if (c.adminFeePercent == null && c.adminFeeFixed == null) {
      ctx.addIssue({ code: "custom", path: ["adminFeePercent"], message: "Informe a taxa (percentual, fixa ou as duas)" });
    }
  })
  .transform((c) => {
    const investment = c.type === "INVESTMENT";
    // Fixed payout (management, or an investment in assets/cash since 22/11 —
    // the Italo contract): the partner gets up to `fixedPayout` per vehicle,
    // pro rata of the days rented; `adminFeePercent` is then the company's fee
    // ON that payout (5% of R$ 1.000 → R$ 950), never a share of the revenue.
    const fixed = c.payoutMode === "FIXED";
    return {
      ...c,
      contributionType: investment ? (c.contributionType ?? null) : null,
      contributionAmount: investment && c.contributionType === "CASH" ? (c.contributionAmount ?? null) : null,
      contributionDate: investment && c.contributionType === "CASH" ? (c.contributionDate ?? null) : null,
      shareBase: investment && !fixed ? (c.shareBase ?? null) : null,
      sharePercent: investment && !fixed ? (c.sharePercent ?? null) : null,
      payoutMode: c.payoutMode,
      adminFeePercent: c.adminFeePercent ?? null,
      adminFeeFixed: fixed ? null : (c.adminFeeFixed ?? null),
      fixedPayout: fixed ? (c.fixedPayout ?? null) : null,
      maintenanceFeePercent: fixed ? (c.maintenanceFeePercent ?? null) : null,
      maintenanceMode: fixed ? (c.maintenanceMode ?? "COST_SHARE") : null,
      // Monthly takes a day of the month; weekly/biweekly a weekday.
      payoutDay: c.payoutFrequency === "MONTHLY" ? (c.payoutDay ?? null) : null,
      payoutWeekday: c.payoutFrequency === "MONTHLY" ? null : (c.payoutWeekday ?? null),
      costs: {
        // Fixed payout: the company does (and pays) the maintenance; the owner's
        // part comes off the payout by the maintenance rule, not by a payer.
        maintenance: fixed ? "COMPANY" : (c.costs.maintenance ?? "COMPANY"),
        insurance: c.costs.insurance ?? "COMPANY",
        tracker: c.costs.tracker ?? "COMPANY",
        taxes: c.costs.taxes ?? "COMPANY",
        fines: c.costs.fines ?? "RENTER",
      },
      endDate: c.endDate ?? null,
    };
  });
export type PartnerContractInput = z.input<typeof partnerContractSchema>;
export type PartnerContractData = z.output<typeof partnerContractSchema>;

/**
 * What the company offers the vehicle's rental for, per recurrence: weekly
 * and/or monthly (one at least; no daily since 22/11/2026). The old single
 * pair (offerRate + offerRatePeriod) is still accepted and becomes the value
 * of that recurrence.
 */
const offer = {
  offerWeekly: money,
  offerMonthly: money,
  offerRate: money,
  offerRatePeriod: z.enum(["DAILY", "WEEKLY", "MONTHLY"]).nullish(),
};

type OfferInput = {
  offerWeekly?: number | null;
  offerMonthly?: number | null;
  offerRate?: number | null;
  offerRatePeriod?: "DAILY" | "WEEKLY" | "MONTHLY" | null;
};

function checkOffer(o: OfferInput, ctx: z.RefinementCtx) {
  if (o.offerRatePeriod === "DAILY" && o.offerWeekly == null && o.offerMonthly == null) {
    ctx.addIssue({ code: "custom", path: ["offerWeekly"], message: "Informe o valor semanal ou mensal (sem diária)" });
    return;
  }
  const weekly = o.offerWeekly ?? (o.offerRatePeriod === "WEEKLY" ? o.offerRate : null);
  const monthly = o.offerMonthly ?? (o.offerRatePeriod === "MONTHLY" ? o.offerRate : null);
  if (!weekly && !monthly) {
    ctx.addIssue({ code: "custom", path: ["offerWeekly"], message: "Informe o valor semanal, o mensal ou os dois" });
  }
}

/** The offers, with the single-value mirror (monthly, else weekly). */
function normalizeOffer<T extends OfferInput>(o: T) {
  const weekly = o.offerWeekly ?? (o.offerRatePeriod === "WEEKLY" ? (o.offerRate ?? null) : null);
  const monthly = o.offerMonthly ?? (o.offerRatePeriod === "MONTHLY" ? (o.offerRate ?? null) : null);
  return {
    ...o,
    offerWeekly: weekly || null,
    offerMonthly: monthly || null,
    offerRate: (monthly || weekly) as number,
    offerRatePeriod: (monthly ? "MONTHLY" : "WEEKLY") as "WEEKLY" | "MONTHLY",
  };
}

export const partnerVehicleSchema = z
  .object({
    vehicleId: z.string().trim().min(1, "Escolha o veículo"),
    acquisitionValue: money,
    joinedAt: isoDay,
    ...offer,
  })
  .superRefine(checkOffer)
  .transform(normalizeOffer);
export type PartnerVehicleInput = z.input<typeof partnerVehicleSchema>;

export const partnerVehicleUpdateSchema = z
  .object({
    acquisitionValue: money,
    ...offer,
    joinedAt: isoDay,
    leftAt: isoDay.nullish(),
  })
  .superRefine(checkOffer)
  .transform(normalizeOffer);
export type PartnerVehicleUpdateInput = z.input<typeof partnerVehicleUpdateSchema>;

/** What the partner may change about themselves in app.parceiro. */
export const partnerProfileSchema = z.object({
  phone: optionalText(20).transform((v) => (v ? onlyDigits(v) || null : null)),
  pixKey: optionalText(140),
});

const scenarioMoney = z.coerce.number().min(0).max(1_000_000).nullable().optional().default(null);
/** The calculator's scenario (a working note, not a term). */
export const calculatorScenarioSchema = z.object({
  count: z.coerce.number().int().min(0).max(1000).nullable().optional().default(null),
  rate: scenarioMoney,
  period: z.enum(["DAILY", "WEEKLY", "MONTHLY"]).nullable().optional().default(null),
  occupancy: z.coerce.number().min(0).max(100).nullable().optional().default(null),
  costs: z
    .object({
      maintenance: scenarioMoney,
      insurance: scenarioMoney,
      tracker: scenarioMoney,
      taxes: scenarioMoney,
      fines: scenarioMoney,
    })
    .partial()
    .default({}),
});

