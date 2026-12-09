import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Rental } from "./rental.entity";
import { isPendingFirstChargeDue, plannedRentCharges, rentChargeIssueDate, rentLeadDays } from "./rent-schedule";

const day = (d: string) => new Date(`${d}T00:00:00Z`);
// Meio-dia em Brasília (15h UTC): o "hoje" do agendador é esse dia.
const at = (d: string) => new Date(`${d}T15:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

const rental = (patch: Partial<Rental> = {}): Rental =>
  ({
    id: "r1",
    startDate: day("2026-12-07"),
    rate: 1800,
    ratePeriod: "MONTHLY",
    paymentWeekday: null,
    rentBillingTiming: "CYCLE_END",
    billingSkipWeekdays: [],
    billingWaivedDays: [],
    rentCredits: [],
    rateSegments: [],
    ...patch,
  }) as unknown as Rental;

describe("antecedência da cobrança de aluguel", () => {
  it("diária no dia, semanal 3 dias antes, mensal 10 dias antes", () => {
    assert.equal(rentLeadDays("DAILY"), 0);
    assert.equal(rentLeadDays("WEEKLY"), 3);
    assert.equal(rentLeadDays("MONTHLY"), 10);
    assert.equal(iso(rentChargeIssueDate("DAILY", day("2027-01-07"))), "2027-01-07");
    assert.equal(iso(rentChargeIssueDate("WEEKLY", day("2027-01-07"))), "2027-01-04");
    assert.equal(iso(rentChargeIssueDate("MONTHLY", day("2027-01-07"))), "2026-12-28");
  });

  it("1ª cobrança perto do vencimento: espera até o dia da antecedência", () => {
    const due = day("2027-01-07");
    assert.equal(isPendingFirstChargeDue("MONTHLY", due, at("2026-12-09")), false);
    assert.equal(isPendingFirstChargeDue("MONTHLY", due, at("2026-12-27")), false);
    assert.equal(isPendingFirstChargeDue("MONTHLY", due, at("2026-12-28")), true);
    // Servidor fora do ar no dia: sai assim que voltar.
    assert.equal(isPendingFirstChargeDue("MONTHLY", due, at("2027-01-08")), true);
    assert.equal(isPendingFirstChargeDue("WEEKLY", due, at("2027-01-03")), false);
    assert.equal(isPendingFirstChargeDue("WEEKLY", due, at("2027-01-04")), true);
  });

  it("às 22h de Brasília ainda é o mesmo dia (o servidor roda em UTC)", () => {
    // 27/12 22h em Brasília = 28/12 01h UTC: ainda não é o dia de sair.
    assert.equal(isPendingFirstChargeDue("MONTHLY", day("2027-01-07"), new Date("2026-12-28T01:00:00Z")), false);
  });

  it("série mensal: a próxima cobrança sai 10 dias antes de vencer", () => {
    const last = { dueDate: day("2027-02-08"), amount: 1800 };
    // Vence 08/03/2027 (segunda): sai em 26/02.
    assert.deepEqual(plannedRentCharges({ rental: rental(), last, now: at("2027-02-25"), max: 10 }).cycles, []);
    const onTime = plannedRentCharges({ rental: rental(), last, now: at("2027-02-26"), max: 10 });
    assert.deepEqual(onTime.cycles.map((c) => iso(c.due)), ["2027-03-08"]);
  });

  it("vencimento empurrado de domingo: os 10 dias contam do dia útil", () => {
    // 07/02/2027 é domingo: vence 08/02 e sai em 29/01.
    const last = { dueDate: day("2027-01-07"), amount: 1800 };
    assert.deepEqual(plannedRentCharges({ rental: rental(), last, now: at("2027-01-28"), max: 10 }).cycles, []);
    const out = plannedRentCharges({ rental: rental(), last, now: at("2027-01-29"), max: 10 });
    assert.deepEqual(out.cycles.map((c) => iso(c.due)), ["2027-02-08"]);
  });

  it("série semanal continua com 3 dias", () => {
    const r = rental({ ratePeriod: "WEEKLY", rate: 450, paymentWeekday: 4 });
    const last = { dueDate: day("2027-01-07"), amount: 450 };
    assert.deepEqual(plannedRentCharges({ rental: r, last, now: at("2027-01-10"), max: 10 }).cycles, []);
    const out = plannedRentCharges({ rental: r, last, now: at("2027-01-11"), max: 10 });
    assert.deepEqual(out.cycles.map((c) => iso(c.due)), ["2027-01-14"]);
  });
});
