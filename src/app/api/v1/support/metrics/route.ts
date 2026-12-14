import { NextResponse } from "next/server";
import { supportMetrics, type SupportCloseReason, type SupportStatus } from "@/core/support/support-ticket";
import { calendarPartsInBrasilia } from "@/core/shared/date";
import { prisma } from "@/infra/db/prisma";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** Midnight in Brasília (UTC-3) of the day `daysBack` days ago. */
function startOfBrasiliaDay(daysBack: number): Date {
  const p = calendarPartsInBrasilia(new Date());
  return new Date(Date.UTC(p.year, p.month - 1, p.day - daysBack, 3, 0, 0));
}

/**
 * GET /api/v1/support/metrics?period=today|7d|30d → the SLA of the tickets
 * opened in the period (Brasília days): totals, resolved by the Estagiário,
 * median waits and subjects; "open now" and the oldest wait are about NOW.
 * Team-wide numbers only — no per-person breakdown (owner: no micromanagement).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const period = new URL(req.url).searchParams.get("period") ?? "today";
  const since = startOfBrasiliaDay(period === "30d" ? 29 : period === "7d" ? 6 : 0);
  const rows = await prisma.supportTicket.findMany({
    // A notice the bot sent (paid refund/payout) that nobody answered is not an atendimento.
    where: {
      OR: [{ openedAt: { gte: since } }, { status: { not: "CLOSED" } }],
      NOT: { openedBy: "SYSTEM", customerMessages: 0 },
    },
    select: {
      status: true,
      openedAt: true,
      firstBotReplyAt: true,
      escalatedAt: true,
      assignedAt: true,
      firstStaffReplyAt: true,
      closedAt: true,
      closeReason: true,
      customerId: true,
      topics: true,
      assignedUserId: true,
    },
  });
  const typed = rows.map((r) => ({
    ...r,
    status: r.status as SupportStatus,
    closeReason: r.closeReason as SupportCloseReason | null,
  }));
  const now = new Date();
  const m = supportMetrics(typed.filter((r) => r.openedAt >= since), now);
  const live = supportMetrics(typed.filter((r) => r.status !== "CLOSED"), now);
  return NextResponse.json({
    total: m.total,
    open: live.open,
    waitingTeam: live.waitingTeam,
    withTeam: live.withTeam,
    resolvedByBot: m.resolvedByBot,
    botResolutionRate: m.botResolutionRate,
    escalated: m.escalated,
    withoutRegistration: m.withoutRegistration,
    medianMinutes: m.medianMinutes,
    oldestWaitingMinutes: live.oldestWaitingMinutes,
    topics: m.topics,
  });
});
