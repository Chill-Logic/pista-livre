import type { Rental } from "./rental.entity";

/**
 * Trecho da linha do tempo de valores da locação: a partir de `from`, vale
 * `rate` (por período da locação) e, dele, `debtSharePerWeek` é parcela de
 * débito do cliente (só faz sentido na diária).
 *
 * Por que trechos: cada dia é calculado com o valor VIGENTE NAQUELE DIA. Com um
 * valor só, mudar a diária amanhã recalcularia o mês inteiro com o valor novo —
 * o cliente passaria a dever o que não devia. Trecho só se acrescenta no fim;
 * mexer no passado é desfazer o último, explicitamente.
 */
export interface RateSegment {
  /** yyyy-mm-dd (data de calendário). */
  from: string;
  rate: number;
  /** Quanto, por semana, é parcela de débito (0 = nenhum). */
  debtSharePerWeek: number;
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/** Os trechos da locação, em ordem; sem nenhum, um só com o valor atual. */
export function rateSegmentsOf(rental: Rental): RateSegment[] {
  if (rental.rateSegments.length) {
    return [...rental.rateSegments].sort((a, b) => a.from.localeCompare(b.from));
  }
  return [
    { from: dayKey(new Date(rental.startDate)), rate: rental.rate, debtSharePerWeek: 0 },
  ];
}

/** O trecho vigente no dia (antes do 1º trecho, vale o 1º). */
export function segmentOn(rental: Rental, day: Date): RateSegment {
  const key = dayKey(day);
  const segments = rateSegmentsOf(rental);
  let current = segments[0];
  for (const s of segments) {
    if (s.from <= key) current = s;
    else break;
  }
  return current;
}

/** Valor do período vigente no dia. */
export function rateOn(rental: Rental, day: Date): number {
  return segmentOn(rental, day).rate;
}

/**
 * Quanto de UMA diária é parcela de débito no dia (semanal ÷ 7, exato — o
 * arredondamento fica para o total). Zero fora da diária.
 */
export function dailyDebtShareOn(rental: Rental, day: Date): number {
  if (rental.ratePeriod !== "DAILY") return 0;
  return segmentOn(rental, day).debtSharePerWeek / 7;
}
