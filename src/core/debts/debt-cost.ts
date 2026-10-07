import {
  debtMonthlyCost,
  debtRemainingInstallments,
  lendersLabel,
  withBalance,
  type Debt,
} from "./debt.entity";

/**
 * O que uma dívida pesa por mês na projeção — a ponte entre o livro de dívidas
 * e a conta de custos. Puro de propósito: a decisão de QUEM entra na conta é
 * dado (`countsAsCost`), não heurística, e esta função só traduz o plano de
 * parcelas em "quanto por mês, por quantos meses".
 */
export interface DebtCostTerm {
  debtId: string;
  /** Quem emprestou — é como o relatório chama a linha ("Banco Pan"). */
  label: string;
  /** R$/mês do plano. */
  monthly: number;
  /** Quantos meses ainda vão sair do caixa (0 = já acabou de pagar). */
  remaining: number;
}

export interface DebtCostTerms {
  /** vehicleId → parcelas que pesam naquele veículo. */
  byVehicle: Map<string, DebtCostTerm[]>;
  /** Dívidas sem veículo que pesam no custo fixo da empresa. */
  company: DebtCostTerm[];
  /** Soma mensal das acima (o overhead que a projeção semeia). */
  companyMonthly: number;
}

/**
 * Separa as dívidas marcadas como custo entre as de veículo e as da empresa.
 * Fica de fora o que não move caixa daqui pra frente: dívida quitada, sem plano
 * (`dueDate` vazio) ou com as parcelas todas vencidas — cobrar por elas no
 * horizonte inflaria o custo de um dinheiro que já saiu.
 */
export function debtCostTerms(
  debts: Debt[],
  today: Date = new Date(),
): DebtCostTerms {
  const byVehicle = new Map<string, DebtCostTerm[]>();
  const company: DebtCostTerm[] = [];

  for (const debt of debts) {
    if (!debt.countsAsCost) continue;
    const balance = withBalance(debt, today).balance;
    const monthly = debtMonthlyCost(debt, balance);
    const remaining = debtRemainingInstallments(debt, balance, today);
    if (monthly <= 0 || remaining <= 0) continue;

    const term: DebtCostTerm = {
      debtId: debt.id,
      label: lendersLabel(debt.lenders),
      monthly,
      remaining,
    };
    if (debt.vehicleId) {
      const list = byVehicle.get(debt.vehicleId) ?? [];
      list.push(term);
      byVehicle.set(debt.vehicleId, list);
    } else {
      company.push(term);
    }
  }

  return {
    byVehicle,
    company,
    companyMonthly:
      Math.round(company.reduce((sum, t) => sum + t.monthly, 0) * 100) / 100,
  };
}
