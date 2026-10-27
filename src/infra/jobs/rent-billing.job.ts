import { container } from "@/infra/container";
import { plannedRentDueDates } from "@/core/rentals/rent-schedule";
import { rateOn } from "@/core/rentals/rate-segments";
import { buildChargeDescription } from "@/lib/charge-description";
import { weekdayLabel } from "@/lib/labels";
import { todayCalendarInBrasilia } from "@/core/shared/date";

/**
 * Quantos DIAS à frente manter cobrança já emitida — a antecedência com que a
 * cobrança aparece antes de vencer. O planejador limita essa janela a UM CICLO
 * (ver `plannedRentDueDates`), então em qualquer periodicidade sai uma cobrança
 * de cada vez: 3 dias de antecedência no semanal/mensal, e na diária só a do
 * próprio dia.
 */
const LOOKAHEAD_DAYS = 3;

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
  // some em silêncio). Toda diária ativa, com ou sem automação: a conciliação
  // e o extrato do cliente leem os abonos.
  const today = todayCalendarInBrasilia(now);
  for (const daily of await container.rentals.listActiveDaily()) {
    await container.rentals.waiveSkippedWeekdays(daily.id, today, weekdayLabel);
    // Valor marcado para o futuro passa a ser o vigente quando o dia chega.
    await container.rentals.syncCurrentRate(daily);
  }

  const rentals = await container.rentals.listAutoBillingActive();
  let created = 0;
  let skipped = 0;

  for (const rental of rentals) {
    // A série é ancorada na última cobrança de aluguel (que segue a primeira
    // data escolhida pelo staff ao habilitar); sem nenhuma, na periodicidade.
    const lastDue = await container.billing.latestRentDueDate(rental.id);
    const { dates, skippedPast } = plannedRentDueDates({
      rental,
      lastDue,
      now,
      horizonDays: LOOKAHEAD_DAYS,
      max: MAX_CHARGES_PER_RENTAL,
    });

    let issued = 0;
    for (const due of dates) {
      if (await container.billing.hasRentChargeOn(rental.id, due)) continue;
      await container.billing.createCharge({
        // Canal da locação: ASAAS emite no gateway; MANUAL cria a cobrança só
        // no nosso banco (o cliente paga no nosso pix, o staff dá a baixa).
        channel: rental.billingChannel,
        rentalId: rental.id,
        customerId: rental.customer.id,
        purpose: "RENT",
        method: rental.paymentMethod ?? "PIX",
        // Valor vigente no dia do vencimento (linha do tempo da locação): um
        // aumento combinado para a semana que vem já sai certo.
        amount: rateOn(rental, due),
        dueDate: due.toISOString().slice(0, 10),
        description: buildChargeDescription({
          purpose: "RENT",
          ratePeriod: rental.ratePeriod,
          vehicle: rental.vehicle,
          code: rental.code,
        }),
      });
      created++;
      issued++;
    }

    // Nada a fazer aqui: a próxima cobrança já existe e vence além do horizonte.
    if (issued === 0) skipped++;
    if (skippedPast > 0) {
      // Só acontece se o serviço ficou fora do ar por mais que a janela. O
      // aluguel desses dias é devido — mas quem emite retroativo é o staff.
      console.warn(
        `[rent-billing] ${rental.code}: ${skippedPast} vencimento(s) no passado não emitidos — verifique se precisa cobrar manualmente`,
      );
    }
  }

  return { created, skipped };
}
