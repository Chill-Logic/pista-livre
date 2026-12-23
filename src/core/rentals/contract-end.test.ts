import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Rental } from "./rental.entity";
import { coverageEnd, rentCountStartOf, rentCyclesFrom } from "./rate-segments";
import { plannedRentCharges } from "./rent-schedule";
import { buildRentLedger } from "./rent-ledger";
import {
  contractEndNoticeKind,
  daysToContractEnd,
  isTermExpired,
  renewalRestartSegment,
  renewedAfterEnd,
} from "./contract-end";

const day = (d: string) => new Date(`${d}T00:00:00Z`);
// Meio-dia em Brasília: o "hoje" do agendador é esse dia.
const at = (d: string) => new Date(`${d}T15:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

// O caso que pediu a regra: semanal de R$ 350, retirada em 23/12/2026, contrato
// até 24/01/2027 (domingo) — 4 semanas e 4 dias de aluguel pós-pago.
const rental = (patch: Partial<Rental> = {}): Rental =>
  ({
    id: "r1",
    status: "ACTIVE",
    startDate: day("2026-12-23"),
    endDate: day("2027-01-24"),
    handoverAt: day("2026-12-23"),
    rate: 350,
    ratePeriod: "WEEKLY",
    paymentWeekday: null,
    rentBillingTiming: "CYCLE_END",
    billingSkipWeekdays: [],
    billingWaivedDays: [],
    rentCredits: [],
    rateSegments: [],
    rentReconcileFrom: null,
    ...patch,
  }) as unknown as Rental;

describe("fim do contrato: a série de aluguel termina nele", () => {
  it("a última semana sai proporcional aos dias até o fim e nenhum ciclo começa depois", () => {
    const r = rental();
    const cycles = [...rentCyclesFrom(r, rentCountStartOf(r), "CYCLE_END")];
    assert.deepEqual(
      cycles.map((c) => [iso(c.start), iso(c.end), c.amount]),
      [
        ["2026-12-24", "2026-12-30", 350],
        ["2026-12-31", "2027-01-06", 350],
        ["2027-01-07", "2027-01-13", 350],
        ["2027-01-14", "2027-01-20", 350],
        ["2027-01-21", "2027-01-24", 200], // 4 de 7 dias
      ],
    );
    const last = cycles[cycles.length - 1];
    assert.equal(last.endsContract, true);
    assert.equal(last.partial, true);
    // Vence no fim (domingo → segunda, como todo vencimento).
    assert.equal(iso(last.nominalDue), "2027-01-24");
    assert.equal(iso(last.due), "2027-01-25");
  });

  it("sem data de fim nada muda: a série segue", () => {
    const r = rental({ endDate: null });
    const cycles = [...rentCyclesFrom(r, rentCountStartOf(r), "CYCLE_END", 8)];
    assert.equal(cycles.length, 8);
    assert.ok(cycles.every((c) => c.amount === 350 && !c.endsContract));
  });

  it("a automação emite a última semana proporcional na antecedência e depois para", () => {
    const last = { dueDate: day("2027-01-20"), amount: 350 };
    const before = plannedRentCharges({ rental: rental(), last, now: at("2027-01-21"), max: 10 });
    assert.deepEqual(before.cycles, []);
    const onTime = plannedRentCharges({ rental: rental(), last, now: at("2027-01-22"), max: 10 });
    assert.deepEqual(onTime.cycles.map((c) => [iso(c.due), c.amount]), [["2027-01-25", 200]]);

    const final = { dueDate: day("2027-01-24"), amount: 200 };
    for (const now of ["2027-01-25", "2027-02-10", "2027-06-01"]) {
      const after = plannedRentCharges({ rental: rental(), last: final, now: at(now), max: 10 });
      assert.deepEqual(after.cycles, [], now);
      assert.equal(after.skippedPast, 0, now);
    }
  });

  it("sem cobrança nenhuma e o contrato já acabado, a 1ª não sai", () => {
    const r = rental({ endDate: day("2027-01-10") });
    assert.deepEqual(plannedRentCharges({ rental: r, last: null, now: at("2027-01-20"), max: 10 }).cycles, []);
  });

  it("o razão conta a última semana proporcional como devida no fim", () => {
    const ledger = buildRentLedger({ rental: rental(), charges: [], today: day("2027-01-24") });
    const owed = ledger!.dueDays.reduce((s, d) => s + d.accrual, 0);
    assert.equal(Math.round(owed * 100) / 100, 1600); // 4 × 350 + 200
    assert.equal(ledger!.current, null);
  });
});

describe("renovação: estender o fim depois que o contrato acabou", () => {
  const renewed = rental({ endDate: day("2027-02-28") });
  const final = { dueDate: day("2027-01-24"), amount: 200 };

  it("a série recomeça no dia seguinte ao fim velho", () => {
    const next = plannedRentCharges({ rental: renewed, last: final, now: at("2027-01-29"), max: 10 });
    // 25/01–31/01, vence 31/01 (domingo → 01/02); sai 3 dias antes do vencimento.
    assert.deepEqual(next.cycles.map((c) => [iso(c.start), iso(c.end), c.amount]), [["2027-01-25", "2027-01-31", 350]]);
  });

  it("sem acerto, as semanas que venceram no intervalo seriam puladas; com acerto, saem", () => {
    const plain = plannedRentCharges({ rental: renewed, last: final, now: at("2027-02-10"), max: 10 });
    // Sem acerto: 2 semanas vencidas puladas, só a próxima sai.
    assert.deepEqual(plain.cycles.map((c) => iso(c.start)), ["2027-02-08"]);
    assert.equal(plain.skippedPast, 2);
    const caught = plannedRentCharges({ rental: renewed, last: final, now: at("2027-02-10"), max: 10, catchUp: true });
    assert.deepEqual(caught.cycles.map((c) => [iso(c.start), c.amount]), [
      ["2027-01-25", 350],
      ["2027-02-01", 350],
    ]);
  });

  it("pré-pago: a cobrança proporcional do fim velho segue cobrindo só até ele", () => {
    const prepaid = rental({ rentBillingTiming: "CYCLE_START" });
    const cycles = [...rentCyclesFrom(prepaid, rentCountStartOf(prepaid), "CYCLE_START")];
    const lastCycle = cycles[cycles.length - 1];
    assert.deepEqual([iso(lastCycle.start), iso(lastCycle.end), lastCycle.amount], ["2027-01-20", "2027-01-24", 250]);
    const charge = { dueDate: lastCycle.nominalDue, amount: lastCycle.amount };
    // Depois de estender, o ciclo de 20/01 é a semana inteira — mas a cobrança só pagou 5 dias.
    const extended = rental({ rentBillingTiming: "CYCLE_START", endDate: day("2027-02-28") });
    assert.equal(iso(coverageEnd(extended, charge, "CYCLE_START")), "2027-01-24");
  });
});

describe("avisos e situação do fim do contrato", () => {
  const today = day("2027-01-17");

  it("conta os dias até o fim", () => {
    assert.equal(daysToContractEnd(rental(), today), 7);
    assert.equal(daysToContractEnd(rental({ endDate: null }), today), null);
  });

  it("avisa 7 dias antes e no dia seguinte ao fim, só locação ativa", () => {
    assert.equal(contractEndNoticeKind(rental(), day("2027-01-17")), "ending");
    assert.equal(contractEndNoticeKind(rental(), day("2027-01-18")), null);
    assert.equal(contractEndNoticeKind(rental(), day("2027-01-24")), null);
    assert.equal(contractEndNoticeKind(rental(), day("2027-01-25")), "expired");
    assert.equal(contractEndNoticeKind(rental({ status: "RETURNED" }), day("2027-01-25")), null);
    assert.equal(contractEndNoticeKind(rental({ endDate: null }), day("2027-01-17")), null);
  });

  it("prazo vencido: ativa com o fim no passado", () => {
    assert.equal(isTermExpired(rental(), day("2027-01-24")), false);
    assert.equal(isTermExpired(rental(), day("2027-01-25")), true);
    assert.equal(isTermExpired(rental({ status: "RETURNED" }), day("2027-01-25")), false);
  });

  it("renovação só quando o fim velho já passou e o novo é depois dele", () => {
    const old = day("2027-01-24");
    assert.equal(renewedAfterEnd(old, day("2027-02-28"), day("2027-01-30")), true);
    assert.equal(renewedAfterEnd(old, null, day("2027-01-30")), true);
    assert.equal(renewedAfterEnd(old, day("2027-02-28"), day("2027-01-20")), false); // estendeu antes do fim
    assert.equal(renewedAfterEnd(old, day("2027-01-10"), day("2027-01-30")), false); // encurtou
    assert.equal(renewedAfterEnd(null, day("2027-02-28"), day("2027-01-30")), false);
  });
});

describe("renovação: extrato e cobrança seguem nos mesmos ciclos", () => {
  const final = { dueDate: day("2027-01-24"), amount: 200 };

  it("a cobrança cortada no fim velho vira um ciclo novo no dia seguinte", () => {
    const extended = rental({ endDate: day("2027-02-28") });
    const seg = renewalRestartSegment(extended, day("2027-01-24"), final);
    assert.deepEqual(seg, { from: "2027-01-25", rate: 350, ratePeriod: "WEEKLY", debtShare: 0, debtSharePeriod: "WEEKLY", restart: true });

    // Com o trecho, o razão vê a semana cortada (200) e as seguintes a partir de 25/01 —
    // os mesmos ciclos que a automação cobra.
    const withRestart = { ...extended, rateSegments: [{ from: "2026-12-23", rate: 350, ratePeriod: "WEEKLY", debtShare: 0, debtSharePeriod: "WEEKLY" }, seg!] } as unknown as Rental;
    const ledger = buildRentLedger({ rental: withRestart, charges: [], today: day("2027-02-01") });
    const cycles = new Map<string, number>();
    for (const d of ledger!.dueDays) cycles.set(iso(d.cycleStart), (cycles.get(iso(d.cycleStart)) ?? 0) + d.accrual);
    assert.deepEqual([...cycles].map(([k, v]) => [k, Math.round(v * 100) / 100]).slice(-2), [["2027-01-21", 200], ["2027-01-25", 350]]);
    const next = plannedRentCharges({ rental: withRestart, last: final, now: at("2027-01-29"), max: 10 });
    assert.deepEqual(next.cycles.map((c) => [iso(c.start), iso(c.end)]), [["2027-01-25", "2027-01-31"]]);
  });

  it("nada a gravar quando o ciclo fechava no fim, sem cobrança até o fim ou na diária", () => {
    const extended = rental({ endDate: null });
    assert.equal(renewalRestartSegment(extended, day("2027-01-20"), { dueDate: day("2027-01-20"), amount: 350 }), null);
    assert.equal(renewalRestartSegment(extended, day("2027-01-24"), { dueDate: day("2027-01-20"), amount: 350 }), null);
    assert.equal(renewalRestartSegment(extended, day("2027-01-24"), null), null);
    assert.equal(renewalRestartSegment(rental({ ratePeriod: "DAILY", rate: 60, endDate: null }), day("2027-01-24"), { dueDate: day("2027-01-24"), amount: 60 }), null);
  });
});
