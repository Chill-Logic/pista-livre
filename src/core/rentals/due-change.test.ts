import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dueChangeFirstCharges, dueChangePlan } from "./due-change";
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
    const now = plannedRentCharges({ rental: after, last, now: new Date("2026-11-10T15:00:00Z"), max: 10 });
    assert.deepEqual(now.cycles.map((c) => [c.due.toISOString().slice(0, 10), c.amount]), [["2026-11-12", 171.43]]);
    const later = plannedRentCharges({
      rental: after,
      last: { dueDate: day("2026-11-12"), amount: 171.43 },
      now: new Date("2026-11-16T15:00:00Z"),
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

  describe("sem nenhuma cobrança de aluguel ainda", () => {
    // LOC-ELEDGQ6M: mensal pós-pago desde 07/12 (conta de 08/12), nada cobrado;
    // em 14/12 (segunda) o cliente quer semanal vencendo toda segunda.
    const monthly = () =>
      rental({
        startDate: day("2026-12-07"),
        rate: 1800,
        ratePeriod: "MONTHLY",
        paymentWeekday: null,
        rateSegments: [{ from: "2026-12-07", rate: 1800, ratePeriod: "MONTHLY", debtShare: 0, debtSharePeriod: "WEEKLY" }],
      } as unknown as Partial<Rental>);
    const monday = day("2026-12-14");
    const weekly = { ratePeriod: "WEEKLY" as const, weekday: 1, rate: 450 };

    it("o ciclo novo começa no início da contagem: a semana 08–14 vence hoje", () => {
      const plan = dueChangePlan(monthly(), null, monday, weekly);
      assert.equal(plan.since, "2026-12-08");
      assert.equal(plan.from, "2026-12-08");
      assert.equal(plan.bridge, null);
      assert.deepEqual(plan.first, { start: "2026-12-08", end: "2026-12-14", due: "2026-12-14", amount: 450 });
    });

    it("a cobrança automática emite essa semana na hora", () => {
      const r = monthly();
      const plan = dueChangePlan(r, null, monday, weekly);
      const after = { ...r, rateSegments: [...r.rateSegments, plan.segment] };
      const cycles = dueChangeFirstCharges(after, plan, monday);
      assert.deepEqual(
        cycles.map((c) => [c.start.toISOString().slice(0, 10), c.due.toISOString().slice(0, 10), c.amount]),
        [["2026-12-08", "2026-12-14", 450]],
      );
    });

    it("vencimento que deixaria pedaço no passado: os dias desde a contagem entram no pedaço", () => {
      // Quinta: o ciclo começaria na sexta 11/12 e o pedaço 08–10 venceria no
      // passado — então vale a regra de sempre, mas o pedaço parte de 08/12.
      const plan = dueChangePlan(monthly(), null, monday, { ...weekly, weekday: 4 });
      assert.equal(plan.from, "2026-12-18");
      assert.deepEqual(plan.bridge, { start: "2026-12-08", end: "2026-12-17", due: "2026-12-17", amount: 580.65 });
      assert.equal(plan.first.due, "2026-12-24");
    });

    it("o pedaço sai na hora; o ciclo novo espera a antecedência", () => {
      const r = monthly();
      const plan = dueChangePlan(r, null, monday, { ...weekly, weekday: 4 });
      const after = { ...r, rateSegments: [...r.rateSegments, plan.segment] };
      const cycles = dueChangeFirstCharges(after, plan, monday);
      assert.deepEqual(cycles.map((c) => [c.due.toISOString().slice(0, 10), c.amount]), [["2026-12-17", 580.65]]);
    });

    it("\"a partir de\" ainda adia", () => {
      const plan = dueChangePlan(monthly(), null, monday, { ...weekly, notBefore: "2026-12-20" });
      assert.equal(plan.from, "2026-12-22");
      assert.equal(plan.bridge?.start, "2026-12-08");
      assert.equal(plan.bridge?.due, "2026-12-21");
    });
  });
});
