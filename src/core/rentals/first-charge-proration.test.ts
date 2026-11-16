import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { firstChargeProration } from "./first-charge-proration";
import type { Rental } from "./rental.entity";
import { rentCyclesFrom } from "./rate-segments";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

const rental = (patch: Partial<Rental> = {}): Rental =>
  ({
    id: "r1",
    // Retirou em 10/11: no pós-pago o aluguel conta do dia seguinte (11/11).
    startDate: day("2026-11-10"),
    rate: 1400,
    ratePeriod: "MONTHLY",
    rentBillingTiming: "CYCLE_END",
    billingSkipWeekdays: [],
    billingWaivedDays: [],
    rentCredits: [],
    rateSegments: [],
    ...patch,
  }) as unknown as Rental;

describe("firstChargeProration", () => {
  it("mensal pós-pago: começou 11/11, 1ª vence 05/12 → 25 de 30 dias", () => {
    const p = firstChargeProration(rental(), day("2026-12-05"));
    assert.ok(p);
    assert.equal(p.full, 1400);
    assert.equal(p.prorated, 1166.67);
    assert.equal(p.days, 25);
    assert.equal(p.cycleDays, 30);
    assert.equal(p.from, "2026-11-11");
    assert.equal(p.through, "2026-12-05");
    assert.deepEqual(p.segment, {
      from: "2026-12-06",
      rate: 1400,
      ratePeriod: "MONTHLY",
      debtShare: 0,
      debtSharePeriod: "WEEKLY",
      restart: true,
    });
  });

  it("com o trecho gravado, o extrato vê o pedaço e depois meses inteiros", () => {
    const r = rental();
    const p = firstChargeProration(r, day("2026-12-05"))!;
    const planned = { ...r, rateSegments: [{ ...p.segment, from: "2026-11-11", restart: undefined }, p.segment] } as unknown as Rental;
    const [first, second] = rentCyclesFrom(planned, day("2026-11-11"), "CYCLE_END", 2);
    assert.equal(first.amount, 1166.67);
    assert.equal(first.end.toISOString().slice(0, 10), "2026-12-05");
    assert.equal(second.amount, 1400);
    assert.equal(second.end.toISOString().slice(0, 10), "2027-01-05");
  });

  it("semanal: começou quarta, vence segunda → 6 de 7 dias", () => {
    const p = firstChargeProration(rental({ rate: 700, ratePeriod: "WEEKLY" } as Partial<Rental>), day("2026-11-16"));
    assert.equal(p?.prorated, 600);
    assert.equal(p?.days, 6);
  });

  it("semanal maior que um ciclo: começou 13/11, vence 23/11 → semana + 4 dias", () => {
    const r = rental({ startDate: day("2026-11-12"), rate: 450, ratePeriod: "WEEKLY" } as Partial<Rental>);
    const p = firstChargeProration(r, day("2026-11-23"));
    assert.ok(p);
    assert.equal(p.extended, true);
    assert.equal(p.days, 11);
    assert.equal(p.full, 450);
    // 13–19 (semana inteira) + 20–23 (4 de 7 dias)
    assert.equal(p.prorated, 707.14);
    assert.equal(p.from, "2026-11-13");
    assert.equal(p.through, "2026-11-23");
    // Só a semana (17–23): 13–16 ficariam sem cobrança.
    assert.equal(p.uncoveredThrough, "2026-11-16");
    assert.equal(p.segment.from, "2026-11-24");
  });

  it("pedaço curto continua igual (sem dias a descobrir)", () => {
    const r = rental({ startDate: day("2026-11-12"), rate: 450, ratePeriod: "WEEKLY" } as Partial<Rental>);
    const p = firstChargeProration(r, day("2026-11-16"));
    assert.equal(p?.extended, false);
    assert.equal(p?.prorated, 257.14);
    assert.equal(p?.uncoveredThrough, null);
  });

  it("mensal maior que um ciclo: começou 11/11, vence 20/12 → mês + 10 dias", () => {
    const p = firstChargeProration(rental(), day("2026-12-20"));
    assert.equal(p?.extended, true);
    assert.equal(p?.prorated, 1851.61);
    assert.equal(p?.uncoveredThrough, "2026-11-20");
  });

  it("não se aplica: ciclo inteiro, pré-pago ou diária", () => {
    assert.equal(firstChargeProration(rental(), day("2026-12-10")), null);
    assert.equal(firstChargeProration(rental({ rentBillingTiming: "CYCLE_START" } as Partial<Rental>), day("2026-12-05")), null);
    assert.equal(firstChargeProration(rental({ ratePeriod: "DAILY", rate: 60 } as Partial<Rental>), day("2026-11-12")), null);
  });

  it("regra do dono: retirou na sexta 13/11, 1ª vence na sexta 20/11 → semana cheia, sem proporcional", () => {
    const r = rental({ startDate: day("2026-11-13"), rate: 450, ratePeriod: "WEEKLY" } as Partial<Rental>);
    assert.equal(firstChargeProration(r, day("2026-11-20")), null);
    const p = firstChargeProration(r, day("2026-11-23"));
    assert.equal(p?.days, 10);
    assert.equal(p?.from, "2026-11-14");
  });

  it("sem cobrança de aluguel, um corte velho de outra tentativa não some com o proporcional (LOC-ZX8J3HYG)", () => {
    const r = rental({
      startDate: day("2026-11-11"),
      rateSegments: [
        { from: "2026-11-11", rate: 1400, ratePeriod: "MONTHLY", debtShare: 0, debtSharePeriod: "WEEKLY" },
        { from: "2026-12-06", rate: 1400, ratePeriod: "MONTHLY", debtShare: 0, debtSharePeriod: "WEEKLY", restart: true },
      ],
    } as Partial<Rental>);
    // Sem fresh, o corte de 06/12 faz 05/12 parecer ciclo exato.
    assert.equal(firstChargeProration(r, day("2026-12-05")), null);
    const p = firstChargeProration(r, day("2026-12-05"), { fresh: true });
    assert.equal(p?.days, 24);
    assert.equal(p?.prorated, 1120);
    const q = firstChargeProration(r, day("2026-12-07"), { fresh: true });
    assert.equal(q?.days, 26);
    assert.equal(q?.prorated, 1213.33);
  });
});
