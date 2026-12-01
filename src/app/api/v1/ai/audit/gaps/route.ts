import { NextResponse } from "next/server";
import { AI_GAP_STATUSES, type AiGapStatus } from "@/core/ai-tools/ai-tool.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireAdmin } from "../../ai-admin";

export const OPTIONS = preflight;

const date = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00-03:00`) : undefined);

/**
 * GET /api/v1/ai/audit/gaps?de=YYYY-MM-DD&ate=YYYY-MM-DD&status=open|resolved|all
 * (default open) → {questions{total, open, resolved, byReason[{reason, count}],
 * items[{id, createdAt, channel, userName, clientName, question, reason,
 * detail, resolution{resolvedAt, resolvedByName, note}|null}]}, denied[{tool, count, people[],
 * lastAt}]}. Lacunas: what people asked and the server couldn't answer — the
 * questions the AI reported (registrar_pergunta_sem_resposta) and the tools
 * refused for lack of permission. ADMIN only.
 */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req);
  const q = new URL(req.url).searchParams;
  const to = date(q.get("ate"));
  const raw = q.get("status") ?? "open";
  const status = (AI_GAP_STATUSES as readonly string[]).includes(raw) ? (raw as AiGapStatus) : "open";
  return NextResponse.json(
    await container.aiPermissions.gaps({
      from: date(q.get("de")),
      to: to ? new Date(to.getTime() + 24 * 60 * 60 * 1000) : undefined,
      status,
    }),
  );
});
