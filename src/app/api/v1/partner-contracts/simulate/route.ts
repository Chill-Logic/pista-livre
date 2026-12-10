import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { z } from "zod";
import {
  PARTNER_CONTRACT_TYPES,
  PARTNER_COST_PAYERS,
  PARTNER_PAYOUT_FREQUENCIES,
  PARTNER_MAINTENANCE_MODES,
  PARTNER_PAYOUT_MODES,
  PARTNER_SHARE_BASES,
} from "@/core/partners/partner.entity";
import { simulatePartnerContract } from "@/core/partners/partner-simulation";
import { ValidationError } from "@/core/shared/errors";
import { RATE_PERIODS } from "@/core/vehicles/vehicle.entity";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const money = z.coerce.number().min(0).max(1_000_000);
const optNumber = z.coerce.number().min(0).max(1_000_000).nullable().optional().default(null);
const payer = z.enum(PARTNER_COST_PAYERS);

const schema = z.object({
  type: z.enum(PARTNER_CONTRACT_TYPES),
  shareBase: z.enum(PARTNER_SHARE_BASES).nullable().optional().default(null),
  sharePercent: optNumber,
  adminFeePercent: optNumber,
  adminFeeFixed: optNumber,
  payoutMode: z.enum(PARTNER_PAYOUT_MODES).default("SHARE"),
  fixedPayout: optNumber,
  maintenanceFeePercent: optNumber,
  maintenanceMode: z.enum(PARTNER_MAINTENANCE_MODES).nullable().optional().default(null),
  payoutFrequency: z.enum(PARTNER_PAYOUT_FREQUENCIES).default("MONTHLY"),
  costs: z.object({ maintenance: payer, insurance: payer, tracker: payer, taxes: payer, fines: payer }),
  vehicles: z
    .array(z.object({ count: z.coerce.number().int().min(0).max(1000), rate: money, ratePeriod: z.enum(RATE_PERIODS) }))
    .max(50),
  occupancyPercent: z.coerce.number().min(0).max(100).default(100),
  monthlyCosts: z.object({
    maintenance: money.default(0),
    insurance: money.default(0),
    tracker: money.default(0),
    taxes: money.default(0),
    fines: money.default(0),
  }),
});

/**
 * POST /api/v1/partner-contracts/simulate {type, shareBase?, sharePercent?,
 * adminFeePercent?, adminFeeFixed?, payoutMode? (SHARE|FIXED), fixedPayout?,
 * maintenanceFeePercent?, maintenanceMode? (COST_SHARE|COST_PLUS_FEE), payoutFrequency, costs{maintenance,
 * insurance, tracker, taxes, fines: COMPANY|PARTNER|RENTER}, vehicles[{count,
 * rate, ratePeriod}], occupancyPercent, monthlyCosts{…per vehicle per month}}
 * → a month of the contract {revenue, costs[], costsByPayer, base, adminFee, maintenanceFee, maintenanceCost, carryOver,
 * partnerGross, partnerNet, companyNet, payoutsPerMonth, partnerPerPayout}.
 * The calculator beside the contract form: the money is computed here, never
 * in the screen. Nothing is saved.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const parsed = schema.safeParse(await readJsonBody(req));
  if (!parsed.success) {
    throw new ValidationError(
      `Simulação inválida: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`,
    );
  }
  return NextResponse.json(simulatePartnerContract(parsed.data));
});
