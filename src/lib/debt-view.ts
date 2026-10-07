/**
 * Como as telas descrevem os juros de uma dívida. Fica num lugar só para a
 * lista, o detalhe e o diálogo contarem a MESMA história — a conta é do domínio
 * (`debtBalance`), aqui é só a frase.
 */
import type {
  Debt,
  DebtBalance,
  DebtInstallment,
} from "@/core/debts/debt.entity";
import { formatCurrency } from "@/lib/format";
import {
  DEBT_INTEREST_PERIOD_LABELS,
  DEBT_INTEREST_PERIOD_UNIT,
  debtInterestBaseLabel,
  debtInterestModeLabel,
} from "@/lib/labels";

/**
 * A frota como o diálogo de dívida precisa dela ("Honda Pop · ABC1D23"). Num
 * lugar só porque três telas abrem o mesmo diálogo — Financeiro, detalhe da
 * dívida e a do próprio veículo.
 */
export function debtVehicleOptions(
  vehicles: { id: string; plate: string; brand: { name: string }; model: { name: string } }[],
): { id: string; label: string }[] {
  return vehicles.map((v) => ({
    id: v.id,
    label: `${v.brand.name} ${v.model.name} · ${v.plate}`,
  }));
}

/**
 * Uma parcela em aberto do jeito que o diálogo de pagamento precisa dela. O
 * plano é derivado (não há linha de parcela no banco), então isto é só a
 * travessia do que `debtInstallments` calculou.
 */
export interface OpenInstallment {
  number: number;
  /** VENCIDA / PARCIAL / A vencer — sem isto, 48 opções iguais escondem quais
   *  já passaram do dia, que são justamente as que pedem ação. */
  status: DebtInstallment["status"];
  /** Total de parcelas do plano (para o rótulo "7/48"). */
  count: number;
  /** YYYY-MM-DD — alimenta o input de data direto. */
  dueDate: string;
  /** O que ainda falta NESTA parcela (uma parcial já abatida não volta). */
  amountDue: number;
}

/**
 * As parcelas que ainda não foram pagas. Vazio quando a dívida é à vista — aí o
 * diálogo volta a sugerir o saldo, que é o comportamento certo para 1 parcela.
 */
export function openInstallments(parcels: DebtInstallment[]): OpenInstallment[] {
  if (parcels.length <= 1) return [];
  return parcels
    .filter((p) => p.status !== "PAID")
    .map((p) => ({
      number: p.number,
      status: p.status,
      count: parcels.length,
      dueDate: p.dueDate.toISOString().slice(0, 10),
      amountDue: Math.round((p.amount - p.paid) * 100) / 100,
    }));
}

/**
 * O selo de situação da dívida. Parcelada e à vista são obrigações diferentes e
 * merecem palavras diferentes: num plano, o que se mede é se ele está sendo
 * cumprido ("Em dia" / "Atrasado"); numa dívida à vista, é a obrigação inteira
 * que está de pé ou venceu ("Em aberto" / "Vencido"). Fica aqui porque três
 * telas mostram o mesmo selo — a mesma dívida não pode falar diferente em cada
 * uma.
 */
export function debtStatusBadge(
  debt: Pick<Debt, "installments">,
  balance: Pick<DebtBalance, "settled">,
  overdue: boolean,
): { label: string; variant: "success" | "destructive" | "warning" | "neutral" } {
  if (balance.settled) return { label: "Quitado", variant: "success" };
  const installment = debt.installments > 1;
  if (overdue) {
    return {
      label: installment ? "Atrasado" : "Vencido",
      variant: "destructive",
    };
  }
  // "Em dia" é notícia boa: não pede o âmbar de quem precisa agir.
  return installment
    ? { label: "Em dia", variant: "neutral" }
    : { label: "Em aberto", variant: "warning" };
}

/**
 * Minúscula só na 1ª letra, para encaixar a frase no meio de outra. Existe
 * porque `toLowerCase()` na frase inteira estragaria o que vem formatado
 * dentro dela — "R$ 768,41" virava "r$ 768,41".
 */
export function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** "1.5" → "1,5": o % também fala português. */
export function formatPercent(value: number): string {
  return String(value).replace(".", ",");
}

/** "5,2 mês(es)" / "1,5 ano(s)" — o tempo corrido na unidade da dívida. */
export function formatElapsed(
  periods: number,
  interestPeriod: Debt["interestPeriod"],
): string {
  const unit = DEBT_INTEREST_PERIOD_UNIT[interestPeriod] ?? "período(s)";
  return `${formatPercent(Number(periods.toFixed(1)))} ${unit}`;
}

/**
 * Quanto a dívida cresce a cada período — só vale anunciar em juros SIMPLES
 * sobre o VALOR EMPRESTADO, o único caso em que o acréscimo é fixo.
 */
export function interestPerPeriod(
  debt: Pick<Debt, "principal" | "interestPercent">,
): number {
  return ((debt.interestPercent ?? 0) * debt.principal) / 100;
}

/**
 * A frase dos juros: "1,5% ao mês (compostos) · R$ 905,47 em 3 mês(es)".
 * Em dívida quitada avisa que a conta congelou ali.
 */
export function debtInterestLabel(
  debt: Pick<
    Debt,
    | "principal"
    | "interestPercent"
    | "interestPeriod"
    | "interestMode"
    | "interestBase"
  >,
  balance: DebtBalance,
): string {
  if (!debt.interestPercent) return "Sem juros";

  const rate = `${formatPercent(debt.interestPercent)}%`;
  const period = DEBT_INTEREST_PERIOD_LABELS[debt.interestPeriod];
  if (debt.interestPeriod === "TOTAL") {
    return `${rate} ${period} · ${formatCurrency(balance.interest)}`;
  }

  const mode = debtInterestModeLabel(debt.interestMode);
  const elapsed = formatElapsed(balance.elapsedPeriods ?? 0, debt.interestPeriod);
  return `${rate} ${period} (${mode} sobre ${debtInterestBaseLabel(
    debt.interestBase,
  )}) · ${formatCurrency(balance.interest)} em ${elapsed}${
    balance.settled ? ", congelado na quitação" : ""
  }`;
}
