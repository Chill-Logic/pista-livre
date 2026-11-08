import { nextDueDay } from "../shared/business-day";

// Pure (no server deps): the gestão's dialog runs it in the browser and the v1
// API serves the same numbers to the SPA — one preview, never two.

const DAY_MS = 86_400_000;
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Fim do 1º ciclo começado em `start` (sem pular dias — é só a prévia). */
function cycleEnd(start: Date, period: string): Date {
  if (period === "WEEKLY") return new Date(start.getTime() + 6 * DAY_MS);
  if (period === "MONTHLY") {
    const next = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate()),
    );
    return new Date(next.getTime() - DAY_MS);
  }
  return start;
}

/**
 * Prévia da troca de periodicidade, do jeito que a cobrança automática faz:
 * a série nova começa no primeiro dia ainda não cobrado (ou na data escolhida,
 * se depois — aí o pedaço do ciclo velho sai proporcional), e o que já venceu
 * desde então sai na hora (acerto).
 */
export function transitionPreview(input: {
  from: string;
  period: string;
  firstUncovered: string;
  timing: "CYCLE_START" | "CYCLE_END";
  today: string;
}) {
  const start = input.from > input.firstUncovered ? input.from : input.firstUncovered;
  let s = parse(start);
  const today = parse(input.today);
  const nominalOf = (cs: Date) =>
    input.timing === "CYCLE_START" ? cs : cycleEnd(cs, input.period);
  // Fora da diária, domingo/feriado empurra só o vencimento (como no ciclo).
  const dueOf = (cs: Date) =>
    input.period === "DAILY" ? nominalOf(cs) : nextDueDay(nominalOf(cs));
  const firstNominal = nominalOf(s);
  const firstDue = dueOf(s);
  let catchUp = 0;
  for (let i = 0; i < 400; i += 1) {
    if (dueOf(s) >= today) break;
    catchUp += 1;
    s = new Date(cycleEnd(s, input.period).getTime() + DAY_MS);
  }
  return {
    start,
    firstDue: iso(firstDue),
    shiftedFrom: firstDue.getTime() !== firstNominal.getTime() ? iso(firstNominal) : null,
    catchUp,
    partialFrom: input.from > input.firstUncovered ? input.firstUncovered : null,
  };
}

