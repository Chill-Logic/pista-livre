import type { Rental } from "./rental.entity";
import {
  coverageEnd,
  isoDay,
  rateSegmentsOf,
  segmentOn,
  type LastRentCharge,
  type RateSegment,
} from "./rate-segments";

/**
 * Fim do contrato (a data de fim da locação). A série de aluguel termina nele
 * (`rentCyclesFrom`/`rentCycleAt`: a última semana/mês sai proporcional), a
 * equipe é avisada antes e, passado o fim com a locação ainda ativa, ela fica
 * "Prazo vencido" até alguém encerrar ou estender (decisões do dono,
 * 2026-12-23).
 */

const DAY_MS = 86_400_000;
const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Quantos dias antes do fim a equipe é avisada. */
export const CONTRACT_END_NOTICE_DAYS = 7;

type EndInfo = Pick<Rental, "status" | "endDate">;

/** Dias até o fim (0 = termina hoje; negativo = já passou); null sem fim. */
export function daysToContractEnd(rental: Pick<Rental, "endDate">, today: Date): number | null {
  if (!rental.endDate) return null;
  return Math.round((utcDay(new Date(rental.endDate)).getTime() - utcDay(today).getTime()) / DAY_MS);
}

/** Locação ATIVA com o fim do contrato já passado: a cobrança parou. */
export function isTermExpired(rental: EndInfo, today: Date): boolean {
  const days = daysToContractEnd(rental, today);
  return rental.status === "ACTIVE" && days != null && days < 0;
}

/**
 * Hoje é dia de avisar a equipe? Sete dias antes do fim e no dia seguinte a
 * ele (prazo vencido, cobrança parada). Só locação ATIVA.
 */
export function contractEndNoticeKind(rental: EndInfo, today: Date): "ending" | "expired" | null {
  if (rental.status !== "ACTIVE") return null;
  const days = daysToContractEnd(rental, today);
  if (days === CONTRACT_END_NOTICE_DAYS) return "ending";
  if (days === -1) return "expired";
  return null;
}

/**
 * A edição estendeu um contrato que JÁ tinha acabado (fim velho antes de hoje,
 * fim novo depois dele ou em aberto)? Aí a cobrança do intervalo sai na hora.
 */
export function renewedAfterEnd(
  beforeEnd: Date | null,
  afterEnd: Date | null,
  today: Date,
): boolean {
  if (!beforeEnd) return false;
  const before = utcDay(new Date(beforeEnd));
  if (before >= utcDay(today)) return false;
  return afterEnd == null || utcDay(new Date(afterEnd)) > before;
}

/**
 * Estender um fim que JÁ cortou uma cobrança (a última semana/mês proporcional
 * foi emitida até o fim velho): o ciclo novo começa no dia seguinte ao fim
 * velho, como numa troca de vencimento — um trecho `restart` ali. Sem ele, o
 * extrato voltaria a contar a semana cortada inteira (fase antiga) enquanto a
 * cobrança seguiu do dia seguinte ao fim, e os dois ficariam um ciclo fora.
 * null = nada a gravar (sem cobrança até o fim velho, ciclo que fechava
 * naturalmente no fim, diária, ou um trecho já gravado depois dele).
 */
export function renewalRestartSegment(
  rental: Rental,
  oldEnd: Date,
  last: LastRentCharge | null,
): RateSegment | null {
  if (!last) return null;
  const end = utcDay(new Date(oldEnd));
  const before = { ...rental, endDate: end } as Rental;
  const seg = segmentOn(before, end);
  if (seg.ratePeriod === "DAILY") return null;
  if (coverageEnd(before, last, rental.rentBillingTiming).getTime() !== end.getTime()) return null;
  // Cobrança cheia = o ciclo fechava no fim de qualquer jeito: a fase não muda.
  if (last.amount >= seg.rate - 0.01) return null;
  const from = isoDay(new Date(end.getTime() + DAY_MS));
  const segments = rateSegmentsOf(rental);
  if (segments[segments.length - 1].from >= from) return null;
  return { ...seg, from, restart: true };
}
