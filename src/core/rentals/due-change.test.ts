import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dueChangePlan } from "./due-change";
import type { Rental } from "./rental.entity";
import { rentCyclesFrom } from "./rate-segments";
import { plannedRentCharges } from "./rent-schedule";

const day = (d: string) => new Date(`${d}T00:00:00Z`);
// 10/11/2026 é uma terça.
const today = day("2026-11-10");

const rental = (patch: Partial<Rental> = {}): Rental =>
  ({
    id: "r1",
    startDate: day("2026-09-01"),
    rate: 400,
    ratePeriod: "WEEKLY",
    paymentWeekday: 1,
    rentBillingTiming: "CYCLE_END",
    billingSkipWeekdays: [],
    billingWaivedDays: [],
    rentCredits: [],
    rateSegments: [],
    ...patch,
  }) as unknown as Rental;

describe("dueChangePlan", () => {
  it("pós-pago semanal de segunda para quinta: 3 dias proporcionais vencendo quinta", () => {
    const plan = dueChangePlan(rental(), { dueDate: day("2026-11-09"), amount: 400 }, today, {
      ratePeriod: "WEEKLY",
      weekday: 4,
      rate: 400,
    });
    assert.deepEqual(plan.bridge, { start: "2026-11-10", end: "2026-11-12", due: "2026-11-12", amount: 171.43 });
    assert.deepEqual(plan.first, { start: "2026-11-13", end: "2026-11-19", due: "2026-11-19", amount: 400 });
    assert.equal(plan.segment.restart, true);
  });

  it("pré-pago: a semana já cobrada fica inteira, o pedaço começa depois dela", () => {
    const plan = dueChangePlan(
      rental({ rentBillingTiming: "CYCLE_START" }),
      { dueDate: day("2026-11-09"), amount: 400 },
      today,
      { ratePeriod: "WEEKLY", weekday: 4, rate: 400 },
    );
    assert.deepEqual(plan.bridge, { start: "2026-11-16", end: "2026-11-18", due: "2026-11-16", amount: 171.43 });
    assert.equal(plan.first.due, "2026-11-19");
  });

  it("semanal para mensal no dia 5: as semanas seguem e só a última sai quebrada", () => {
    const plan = dueChangePlan(rental(), { dueDate: day("2026-11-09"), amount: 400 }, today, {
      ratePeriod: "MONTHLY",
      monthDay: 5,
      rate: 1600,
    });
    assert.equal(plan.from, "2026-12-06");
    assert.deepEqual(plan.bridge, { start: "2026-12-01", end: "2026-12-05", due: "2026-12-05", amount: 285.71 });
    assert.deepEqual(plan.first, { start: "2026-12-06", end: "2027-01-05", due: "2027-01-05", amount: 1600 });
  });

  it("série atrasada: o ciclo que já fechou não se move", () => {
    const r = rental();
    const last = { dueDate: day("2026-11-02"), amount: 400 };
    const plan = dueChangePlan(r, last, today, { ratePeriod: "WEEKLY", weekday: 4, rate: 400 });
    assert.equal(plan.uncharged, 1);
    assert.equal(plan.bridge?.start, "2026-11-10");
    const after = { ...r, rateSegments: [...r.rateSegments, { from: "2026-09-01", rate: 400, ratePeriod: "WEEKLY" as const, debtShare: 0, debtSharePeriod: "WEEKLY" as const }, plan.segment] };
    const [closed] = rentCyclesFrom(after, day("2026-11-03"), "CYCLE_END", 1);
    assert.equal(closed.end.toISOString().slice(0, 10), "2026-11-09");
    assert.equal(closed.amount, 400);
  });

  it("da diária para semanal: as diárias seguem até a véspera, sem pedaço quebrado", () => {
    const plan = dueChangePlan(
      rental({ ratePeriod: "DAILY", rate: 60 }),
      { dueDate: day("2026-11-09"), amount: 60 },
      today,
      { ratePeriod: "WEEKLY", weekday: 4, rate: 400 },
    );
    assert.equal(plan.bridge, null);
    assert.equal(plan.from, "2026-11-13");
  });

  it("o mesmo vencimento e valor: nada muda", () => {
    assert.throws(
      () =>
        dueChangePlan(rental(), { dueDate: day("2026-11-09"), amount: 400 }, today, {
          ratePeriod: "WEEKLY",
          weekday: 1,
          rate: 400,
        }),
      /Nada muda/,
    );
  });

  it("pós-pago mensal não aceita o dia 28 (o ciclo começaria no 29)", () => {
    assert.throws(
      () =>
        dueChangePlan(rental(), null, today, { ratePeriod: "MONTHLY", monthDay: 28, rate: 1600 }),
      /ValidationError|Dados inválidos/,
    );
  });

  it("a cobrança automática emite o pedaço quebrado e depois o ciclo novo", () => {
    const r = rental();
    const last = { dueDate: day("2026-11-09"), amount: 400 };
    const plan = dueChangePlan(r, last, today, { ratePeriod: "WEEKLY", weekday: 4, rate: 400 });
    const after = { ...r, rateSegments: [{ from: "2026-09-01", rate: 400, ratePeriod: "WEEKLY" as const, debtShare: 0, debtSharePeriod: "WEEKLY" as const }, plan.segment] };
    const now = plannedRentCharges({ rental: after, last, now: new Date("2026-11-10T15:00:00Z"), horizonDays: 3, max: 10 });
    assert.deepEqual(now.cycles.map((c) => [c.due.toISOString().slice(0, 10), c.amount]), [["2026-11-12", 171.43]]);
    const later = plannedRentCharges({
      rental: after,
      last: { dueDate: day("2026-11-12"), amount: 171.43 },
      now: new Date("2026-11-16T15:00:00Z"),
      horizonDays: 3,
      max: 10,
    });
    assert.deepEqual(later.cycles.map((c) => [c.due.toISOString().slice(0, 10), c.amount]), [["2026-11-19", 400]]);
  });

  it("a partir de uma data: o ciclo novo começa no 1º vencimento depois dela", () => {
    const plan = dueChangePlan(rental(), { dueDate: day("2026-11-09"), amount: 400 }, today, {
      ratePeriod: "WEEKLY",
      weekday: 6,
      rate: 400,
      notBefore: "2026-11-20",
    });
    // Sábado de vencimento no pós-pago = ciclo de domingo a sábado.
    assert.equal(plan.from, "2026-11-22");
    assert.deepEqual(plan.bridge, { start: "2026-11-17", end: "2026-11-21", due: "2026-11-21", amount: 285.71 });
    assert.equal(plan.first.due, "2026-11-28");
  });

  it("domingo não é opção de vencimento", () => {
    assert.throws(
      () =>
        dueChangePlan(rental(), { dueDate: day("2026-11-09"), amount: 400 }, today, {
          ratePeriod: "WEEKLY",
          weekday: 0,
          rate: 400,
        }),
      (error: { details?: { weekday?: string } }) => /Domingo/.test(error.details?.weekday ?? ""),
    );
  });
});
