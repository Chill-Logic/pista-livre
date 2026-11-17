import type { Payment } from "../payments/payment.entity";
import type { RentStatement } from "../rentals/rent-statement";

/** Um pedaço do saldo que nunca virou cobrança (ex.: o último pedaço do mensal). */
export interface UnchargedPeriod {
  /** yyyy-mm-dd: primeiro e último dia COBRADO (abonados ficam de fora). */
  from: string;
  to: string;
  amount: number;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * O que está no saldo devedor sem cobrança emitida para cobrir: vigências em
 * aberto (ou pagas em parte) sem nenhuma cobrança de aluguel cuja vigência
 * (`referenceDate ?? dueDate`) caia dentro delas. Caso típico: a locação
 * mensal encerrada no meio do ciclo — o pedaço proporcional entra no saldo,
 * mas a automação nunca emitiu cobrança para ele. Assim a prévia do link de
 * pagamento mostra a conta inteira, não só as cobranças.
 */
export function unchargedPeriods(statement: RentStatement, charges: Payment[]): UnchargedPeriod[] {
  const rentVigencies = charges
    .filter((c) => c.purpose === "RENT")
    .map((c) => c.referenceDate ?? c.dueDate)
    .filter((d): d is Date => d != null)
    .map((d) => new Date(d).getTime());

  const out: UnchargedPeriod[] = [];
  for (const cycle of statement.cycles ?? []) {
    if ((cycle.state !== "OPEN" && cycle.state !== "PARTIAL") || cycle.missing <= 0.004) continue;
    const start = cycle.start.getTime();
    const end = cycle.end.getTime();
    if (rentVigencies.some((t) => t >= start && t <= end)) continue;
    const billed = (statement.days ?? []).filter(
      (d) =>
        d.cycleStart.getTime() === start && (d.state === "OPEN" || d.state === "PARTIAL"),
    );
    const first = billed[0]?.date ?? cycle.start;
    const last = billed[billed.length - 1]?.date ?? cycle.end;
    const prev = out[out.length - 1];
    // Dias seguidos sem cobrança (ex.: diária sem automação) viram uma faixa só.
    if (prev && new Date(`${prev.to}T00:00:00Z`).getTime() + 86_400_000 === first.getTime()) {
      prev.to = day(last);
      prev.amount = Math.round((prev.amount + cycle.missing) * 100) / 100;
      continue;
    }
    out.push({ from: day(first), to: day(last), amount: Math.round(cycle.missing * 100) / 100 });
  }
  return out;
}
