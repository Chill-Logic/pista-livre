import { container } from "@/infra/container";
import {
  cautionChargeLabels,
  cautionParcelsToEmit,
  matchCautionCharges,
  planCautionCharges, CAUTION_LOOKAHEAD_DAYS } from "@/core/rentals/caution-plan";
import { dueChangeFirstCharges, type DueChangePlan } from "@/core/rentals/due-change";
import type { RentCycle } from "@/core/rentals/rate-segments";
import { isPendingFirstChargeDue, plannedRentCharges } from "@/core/rentals/rent-schedule";
import type { Rental } from "@/core/rentals/rental.entity";
import { buildChargeDescription } from "@/lib/charge-description";
import { emitFirstRentCharge } from "@/lib/rentals/first-rent-charge";
import { weekdayLabel } from "@/lib/labels";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { isDuplicateRentCharge } from "@/core/shared/errors";

/**
 * Caução: quantos DIAS antes de vencer a parcela sai. O aluguel tem antecedência
 * por periodicidade (`rentLeadDays`: diária no dia, semanal 3, mensal 10).
 */

/**
 * Teto por locação por execução. Segura os dois cenários ruins: um horizonte mal
 * configurado e um servidor que ficou dias fora do ar (a série retoma do último
 * vencimento, então haveria muita data atrasada pra preencher de uma vez). O que
 * sobrar entra nas próximas execuções, sem rajada no gateway.
 */
const MAX_CHARGES_PER_RENTAL = 10;

export async function runRentBillingJob(
  now = new Date(),
): Promise<{ created: number; skipped: number }> {
  // Na diária, o dia da semana que não cobra vira dia ABONADO registrado (não
  // some em silêncio) — a conciliação, o extrato e a cobrança leem os abonos
  // (a regra continua gravada: derivá-la na leitura mexeria no cálculo da
  // cobrança). A escrita é atômica (versão otimista), então não atropela um
  // abono/desconto lançado na tela ao mesmo tempo. O valor/periodicidade
  // vigentes são derivados dos trechos na leitura; aqui só a cópia para SQL
  // (e o aviso de troca de periodicidade) acompanha o trecho que começa hoje.
  const today = todayCalendarInBrasilia(now);
  for (const active of await container.rentals.listActive()) {
    await container.rentals.waiveSkippedWeekdays(active.id, today, weekdayLabel);
    await container.rentals.refreshStoredRate(active);
  }

  // The vehicle follows its rental; a sync that failed when a payment moved
  // (fire-and-forget on the event bus) is redone here.
  await container.rentals.resyncOpenRentalVehicles();

  const rentals = await container.rentals.listAutoBillingActive();
  let created = 0;
  let skipped = 0;
  for (const rental of rentals) {
    // One rental failing (gateway down, customer without CPF in the Asaas)
    // must not stop the others; the team hears about it once a day.
    try {
      const issued = await billRental(rental, now);
      created += issued;
      if (issued === 0) skipped++;
    } catch (error) {
      skipped++;
      const reason = String((error as Error).message ?? error);
      console.error(`[rent-billing] ${rental.code}: ${reason}`);
      await container.notifications
        .notify({
          type: "billing.failed",
          title: "Cobrança automática falhou",
          body: `${rental.code} (${rental.customer.name}): ${reason}`,
          url: `/gestao/locacoes/${rental.id}`,
          dedupKey: `billing-failed:${rental.id}:${today.toISOString().slice(0, 10)}`,
        })
        .catch(() => undefined);
    }
  }

  created += await runCautionAutoBilling(now);
  return { created, skipped };
}

/**
 * Caução on automatic: each rental emits the parcels due in the next
 * CAUTION_LOOKAHEAD_DAYS that were not charged yet (same match as "Emitir cobrança":
 * same day or same amount). Through the rental's channel (Asaas or manual).
 * A rental failing does not stop the others; the team gets a notice.
 */
async function runCautionAutoBilling(now: Date): Promise<number> {
  const today = todayCalendarInBrasilia(now).toISOString().slice(0, 10);
  let created = 0;
  for (const rental of await container.rentals.listCautionAutoBilling()) {
    try {
      const plan = planCautionCharges(rental);
      if (!plan.length) continue;
      const charges = (await container.billing.listStoredChargesByRental(rental.id))
        .filter((c) => c.purpose === "CAUTION" && c.dueDate)
        .map((c) => ({
          amount: c.amount,
          // A parcela que a cobrança paga: o "referente a" (se ela foi empurrada
          // para o dia útil) ou o próprio vencimento.
          dueDate: new Date((c.referenceDate ?? c.dueDate) as Date).toISOString().slice(0, 10),
          status: c.status,
        }));
      // Numbered as the button numbers them ("Parcela 2/4", "Entrada").
      const labels = cautionChargeLabels(plan, charges);
      const rows = plan.map((item, n) => ({ ...item, label: labels[n] }));
      const due = cautionParcelsToEmit(rows, matchCautionCharges(plan, charges), today, CAUTION_LOOKAHEAD_DAYS);
      for (const item of due) {
        const label = item.label ?? undefined;
        await container.billing.createCharge({
          rentalId: rental.id,
          customerId: rental.customer.id,
          method: rental.paymentMethod ?? "PIX",
          amount: item.amount,
          // Domingo/feriado vence no próximo dia útil; a data do plano vai junto.
          dueDate: item.chargeDueDate,
          referenceDate: item.dueDate,
          purpose: "CAUTION",
          label,
          channel: rental.billingChannel,
          description: buildChargeDescription({
            purpose: "CAUTION",
            vehicle: rental.vehicle,
            code: rental.code,
            installmentLabel: label ?? null,
          }),
        });
        created++;
      }
    } catch (error) {
      const reason = String((error as Error).message ?? error);
      console.error(`[caution-billing] ${rental.code}: ${reason}`);
      await container.notifications
        .notify({
          type: "billing.failed",
          title: "Cobrança automática da caução falhou",
          body: `${rental.code} (${rental.customer.name}): ${reason}`,
          url: `/gestao/locacoes/${rental.id}`,
          dedupKey: `caution-failed:${rental.id}:${today}`,
        })
        .catch(() => undefined);
    }
  }
  return created;
}

/**
 * Emite o que falta da série de UMA locação. Também chamado logo depois de uma
 * troca de valores/periodicidade, para o acerto (ex.: as diárias de um mês que
 * virou diária) sair na hora, sem esperar a próxima rodada do job.
 */
export async function billRental(rental: Rental, now = new Date()): Promise<number> {
  // 1ª cobrança deixada para "perto do vencimento": até o dia da antecedência
  // nada sai; nesse dia sai ela (a mesma do "Emitir agora") e a série segue
  // dela na próxima rodada.
  const pending = rental.pendingFirstCharge;
  if (pending) {
    if (!isPendingFirstChargeDue(rental.ratePeriod, new Date(pending.dueDate), now)) return 0;
    const paymentId = await emitFirstRentCharge(rental.id, {
      dueDate: pending.dueDate,
      amount: pending.amount,
      channel: rental.billingChannel,
    });
    await container.rentals.clearPendingFirstCharge(rental.id);
    return paymentId ? 1 : 0;
  }

  // A série continua do primeiro dia ainda não coberto pela última cobrança
  // de aluguel; sem nenhuma, começa na periodicidade.
  const last = await container.billing.latestRentCharge(rental.id);
  const { cycles, skippedPast } = plannedRentCharges({
    rental,
    last,
    now,
    max: MAX_CHARGES_PER_RENTAL,
  });

  const issued = await issueRentCycles(rental, cycles);

  if (skippedPast > 0) {
    // Só acontece se o serviço ficou fora do ar por mais que a janela. O
    // aluguel desses dias é devido — mas quem emite retroativo é o staff.
    console.warn(
      `[rent-billing] ${rental.code}: ${skippedPast} vencimento(s) no passado não emitidos — verifique se precisa cobrar manualmente`,
    );
  }
  return issued;
}

/**
 * Logo depois de "Trocar vencimento" numa locação que ainda não tinha nenhuma
 * cobrança de aluguel: a 1ª cobrança guardada para "perto do vencimento" era do
 * ciclo velho e sai de cena; emite o que a troca deixou devido (pedaço
 * quebrado, ciclos velhos sem cobrar) e o 1º ciclo novo, se já estiver na
 * antecedência. Daí em diante a série segue da última cobrança, como sempre.
 */
export async function billAfterDueChange(
  rental: Rental,
  plan: DueChangePlan,
  now = new Date(),
): Promise<number> {
  if (rental.pendingFirstCharge) await container.rentals.clearPendingFirstCharge(rental.id);
  const cycles = dueChangeFirstCharges(rental, plan, todayCalendarInBrasilia(now), MAX_CHARGES_PER_RENTAL);
  return issueRentCycles(rental, cycles);
}

/**
 * Logo depois de estender o fim de uma locação cujo contrato JÁ tinha acabado:
 * a cobrança parou no fim velho, então os ciclos entre ele e hoje são devidos e
 * saem na hora, mesmo vencidos (exceção ao "nada retroativo", como na troca de
 * periodicidade). Daí em diante a série segue como sempre.
 */
export async function billAfterRenewal(rental: Rental, now = new Date()): Promise<number> {
  if (rental.status !== "ACTIVE" || !rental.autoBillingEnabled || rental.pendingFirstCharge) return 0;
  const last = await container.billing.latestRentCharge(rental.id);
  if (!last) return 0;
  const { cycles } = plannedRentCharges({ rental, last, now, max: MAX_CHARGES_PER_RENTAL, catchUp: true });
  return issueRentCycles(rental, cycles);
}

/** Emite os ciclos de aluguel (dedup pela vigência); devolve quantos saíram. */
async function issueRentCycles(rental: Rental, cycles: RentCycle[]): Promise<number> {
  let issued = 0;
  for (const cycle of cycles) {
    // Dedup pela vigência: a cobrança empurrada de domingo/feriado guarda o
    // vencimento nominal como "referente a".
    if (await container.billing.hasRentChargeOn(rental.id, cycle.nominalDue)) continue;
    const created = await container.billing.createCharge({
      // Canal da locação: ASAAS emite no gateway; MANUAL cria a cobrança só
      // no nosso banco (o cliente paga no nosso pix, o staff dá a baixa).
      channel: rental.billingChannel,
      rentalId: rental.id,
      customerId: rental.customer.id,
      purpose: "RENT",
      method: rental.paymentMethod ?? "PIX",
      // Valor do ciclo pela linha do tempo (proporcional quando a troca de
      // periodicidade cortou o ciclo).
      amount: cycle.amount,
      dueDate: cycle.due.toISOString().slice(0, 10),
      // Igual ao vencimento vira null no serviço; difere quando empurrado.
      referenceDate: cycle.nominalDue.toISOString().slice(0, 10),
      description: buildChargeDescription({
        purpose: "RENT",
        ratePeriod: cycle.period,
        vehicle: rental.vehicle,
        code: rental.code,
      }),
    }).then(
      () => true,
      (error: unknown) => {
        // A concurrent run (or a click) took the day first: the database holds
        // one series charge per day, so this one is simply not needed.
        if (isDuplicateRentCharge(error)) return false;
        throw error;
      },
    );
    if (created) issued++;
  }
  return issued;
}
