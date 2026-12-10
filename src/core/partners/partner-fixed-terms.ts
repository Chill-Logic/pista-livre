import type { PartnerMaintenanceMode, PartnerPayoutMode } from "./partner.entity";

const cents = (n: number) => Math.round(n * 100) / 100;
const PERCENT = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const percent = (n: number) => `${PERCENT.format(n)}%`;

/**
 * The fixed payout per vehicle/month once the company's fee on it is taken
 * (R$ 1.000 with 5% → R$ 950): the cap the partner can receive, before the
 * days rented and the maintenance. Same formula as the simulation and the
 * month statement (cap − cap × fee), rounded to the cent. Null without a payout.
 */
export function netFixedPayout(fixedPayout: number | null | undefined, adminFeePercent: number | null | undefined): number | null {
  if (fixedPayout == null) return null;
  const cap = Math.max(0, fixedPayout);
  return cents(cap - cap * (Math.max(0, adminFeePercent ?? 0) / 100));
}

/**
 * How the month's maintenance reaches the fixed payout, in words:
 * "10% da conta da oficina do mês" (COST_SHARE), "A conta da oficina do mês
 * + 10%" (COST_PLUS_FEE), "A conta da oficina do mês, pelo custo" (COST_PLUS_FEE
 * at 0%) or "A empresa paga a oficina" (nothing comes off the payout).
 */
export function maintenanceRuleLabel(
  mode: PartnerMaintenanceMode | null | undefined,
  feePercent: number | null | undefined,
): string {
  const pct = Math.max(0, feePercent ?? 0);
  if (mode === "COST_PLUS_FEE") {
    return pct ? `A conta da oficina do mês + ${percent(pct)}` : "A conta da oficina do mês, pelo custo";
  }
  return pct ? `${percent(pct)} da conta da oficina do mês` : "A empresa paga a oficina";
}

export type FixedTerms = {
  payoutMode?: PartnerPayoutMode | null;
  fixedPayout?: number | null;
  adminFeePercent?: number | null;
  maintenanceMode?: PartnerMaintenanceMode | null;
  maintenanceFeePercent?: number | null;
};

/**
 * What the API adds to a contract's terms so no client redoes the math or
 * the wording: both null unless the payout is FIXED.
 */
export function fixedTermsView(terms: FixedTerms): { netFixedPayout: number | null; maintenanceRule: string | null } {
  if (terms.payoutMode !== "FIXED") return { netFixedPayout: null, maintenanceRule: null };
  return {
    netFixedPayout: netFixedPayout(terms.fixedPayout ?? 0, terms.adminFeePercent),
    maintenanceRule: maintenanceRuleLabel(terms.maintenanceMode, terms.maintenanceFeePercent),
  };
}
