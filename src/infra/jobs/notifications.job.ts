import { paymentAmounts } from "@/core/payments/payment.entity";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { closeStaleTickets } from "@/lib/support/tickets";
import { sweepRequestKeys } from "@/infra/http/request-keys";
import { tickOfClock } from "./job-lock";

/** The pix check reads the Inter statement: every 30 min is plenty (the webhook covers the rest). */
const RECONCILIATION_EVERY_TICKS = 3;
const TICK_MS = 10 * 60 * 1000;
/** How long a request may wait for its "envio concluído" before the job sends the notice itself. */
export const SUBMIT_GRACE_MS = 5 * 60 * 1000;
/** How long after the digest hour it may still go out (a deploy or restart at 8h). */
const DIGEST_WINDOW_HOURS = 4;

/** The hour in Brasília (the server clock is UTC). */
const hourInBrasilia = (now: Date) =>
  Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(now),
  ) % 24;

/**
 * Every 10 minutes: the daily digest once the digest hour arrives (Brasília;
 * claimed atomically, so it goes out once a day even with restarts) and, every
 * third tick, new "Pix para conciliar" suggestions. Each part fails alone.
 */
export async function runNotificationsJob(
  now = new Date(),
): Promise<{ digest: number; pix: number; overdue: number }> {
  let digest = 0;
  let pix = 0;
  let overdue = 0;
  try {
    const hour = hourInBrasilia(now);
    const digestHour = await container.notifications.digestHour();
    // A window, not "any time after": a server that boots at night must not send "Bom dia".
    if (hour >= digestHour && hour < digestHour + DIGEST_WINDOW_HOURS) {
      const today = todayCalendarInBrasilia(now);
      if (await container.notifications.claimDigest(today.toISOString().slice(0, 10))) {
        digest = await container.notificationRouter.sendDailyDigest(today, now);
      }
    }
  } catch (error) {
    console.error("[notifications] resumo do dia falhou:", error);
  }
  // From the clock, not a counter in memory: the same cadence on any instance and after a restart.
  if (tickOfClock(now, TICK_MS) % RECONCILIATION_EVERY_TICKS === 0) {
    try {
      pix = await container.notificationRouter.checkReconciliation();
      await container.notificationRouter.checkBankCredits();
    } catch (error) {
      console.warn(`[notifications] pix para conciliar: ${String((error as Error).message ?? error)}`);
    }
  }
  // Rent due soon (N days monthly, Y days weekly — the group settings).
  try {
    const s = await container.notifications.groupSettings();
    await container.notificationRouter.checkDueSoon(todayCalendarInBrasilia(now), {
      monthly: s.dueSoonMonthlyDays,
      weekly: s.dueSoonWeeklyDays,
      monthlyEvery: s.dueSoonMonthlyEvery,
      weeklyEvery: s.dueSoonWeeklyEvery,
    });
  } catch (error) {
    console.warn(`[notifications] vence em breve: ${String((error as Error).message ?? error)}`);
  }
  // Contract ending in 7 days / ended yesterday and still active.
  try {
    await container.notificationRouter.checkContractEnds(todayCalendarInBrasilia(now));
  } catch (error) {
    console.warn(`[notifications] fim de contrato: ${String((error as Error).message ?? error)}`);
  }
  // Charges crossing 1, 3, 7 or 15 days late (deduplicated per charge and mark).
  try {
    const charges = await container.billing.listChargesToCollect();
    overdue = await container.notificationRouter.checkOverdue(
      charges.map((c) => ({
        id: c.payment.id,
        dueDate: c.payment.dueDate,
        amount: paymentAmounts(c.payment).amount,
        customer: c.customerName,
        rentalId: c.payment.rentalId,
        rentalCode: c.rentalCode,
      })),
      todayCalendarInBrasilia(now),
    );
  } catch (error) {
    console.warn(`[notifications] cobranças em atraso: ${String((error as Error).message ?? error)}`);
  }
  // WhatsApp tickets gone quiet (2 h with the Estagiário, 24 h with the team): closed,
  // so the Atendimento list and its numbers stay true without new messages.
  try {
    await closeStaleTickets(now);
  } catch (error) {
    console.warn(`[notifications] atendimentos parados: ${String((error as Error).message ?? error)}`);
  }
  // "Envio concluído" that never came (old app, closed tab, crash between the
  // files and the notice): the request is told to the team anyway.
  try {
    const cutoff = new Date(now.getTime() - SUBMIT_GRACE_MS);
    await container.reimbursements.submitStale(cutoff);
    await container.maintenanceRequests.submitStale(cutoff);
  } catch (error) {
    console.warn(`[notifications] pedidos sem envio concluído: ${String((error as Error).message ?? error)}`);
  }
  // Group notices stuck "sending" (the process died mid-send): closed as FAILED,
  // so they show in "Reenviar" instead of hanging forever.
  try {
    const stuck = await container.notifications.closeStuckGroupNotices(now);
    if (stuck > 0) console.warn(`[notifications] ${stuck} aviso(s) do grupo interrompido(s) no envio: marcados como falha`);
  } catch (error) {
    console.warn(`[notifications] avisos presos em envio: ${String((error as Error).message ?? error)}`);
  }
  // Expired idempotency keys and used signatures.
  try {
    await sweepRequestKeys(now);
  } catch (error) {
    console.warn(`[notifications] limpeza de chaves de pedido: ${String((error as Error).message ?? error)}`);
  }
  return { digest, pix, overdue };
}
