import type { Plan } from "@/core/plans/plan.entity";
import { formatCurrency } from "./format";
import { ratePeriodSuffix } from "./labels";

/** "R$ 1.600,00 /mês" — o preço como o cliente lê. */
export function planPriceLabel(plan: Plan): string {
  return `${formatCurrency(plan.rate)} /${ratePeriodSuffix(plan.ratePeriod)}`;
}

/** "28 meses · o veículo passa a ser seu" — os termos, em uma linha. */
export function planTermsLabel(plan: Plan): string {
  const parts: string[] = [];
  if (plan.durationMonths) {
    parts.push(
      plan.durationMonths === 1 ? "1 mês" : `${plan.durationMonths} meses`,
    );
  } else {
    parts.push("sem prazo fixo");
  }
  if (plan.renewable) parts.push("renovável");
  if (plan.noFidelity) parts.push("sem fidelidade");
  parts.push(
    plan.ownershipAtEnd
      ? "o veículo passa a ser seu ao fim"
      : "o veículo permanece da empresa",
  );
  return parts.join(" · ");
}
