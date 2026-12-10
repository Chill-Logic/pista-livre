import { NextResponse } from "next/server";
import { z } from "zod";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { STATEMENT_SOURCES } from "@/core/statements/statement.entity";
import { container } from "@/infra/container";
import { transactionTypeLabel } from "@/lib/labels";
import {
  apiRoute,
  pageOf,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";

export const OPTIONS = preflight;

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use AAAA-MM-DD)")
  .optional();
const querySchema = z.object({
  start: isoDay,
  end: isoDay,
  source: z.enum(["ASAAS", "INTER", "ALL"]).default("ALL"),
});

/**
 * GET /api/v1/finance/statement?start=&end=&source=ASAAS|INTER|ALL&page=&pageSize=
 * The consolidated statement of the Financeiro: the SAME lines as the export
 * (`StatementService.load`) — counterparty, our note, internal-transfer flag —
 * merged newest first and paged. Default period: the last 30 days (Brasília).
 * Each source is independent: one bank down comes back in `sources[].error`
 * without voiding the other; a source that came INCOMPLETE says what in
 * `sources[].warnings`. Each line carries `key` (stable: Asaas id /
 * `inter:<idTransacao>`) and `legacyKey` (the old composite key of an Inter
 * line, or null) — send both back on PATCH …/annotation. Read-only (except the
 * automatic internal-transfer mark, recorded on first sight).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const q = parseQuery(querySchema, {
    start: url.searchParams.get("start") || undefined,
    end: url.searchParams.get("end") || undefined,
    source: url.searchParams.get("source") || undefined,
  });
  const today = todayCalendarInBrasilia();
  const end = q.end ?? today.toISOString().slice(0, 10);
  const start =
    q.start ?? new Date(today.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);

  const sources = q.source === "ALL" ? STATEMENT_SOURCES : [q.source];
  const views = await Promise.all(
    sources.map((s) => container.statements.load(s, { start, end })),
  );
  const lines = views
    .flatMap((v) =>
      v.lines.map((l) => ({
        ...l,
        source: v.source,
        // PT label with the gestão's fallback (prettified code), so a type the
        // map doesn't know yet still reads as words, never as a raw code.
        typeLabel: l.type ? transactionTypeLabel(l.type) : null,
      })),
    )
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

  return NextResponse.json({
    ...pageOf(lines, url),
    period: { start, end },
    sources: views.map((v) => ({
      source: v.source,
      totals: v.totals,
      truncated: v.truncated,
      error: v.error,
      // Usable but incomplete (no payer, internal transfers not checked, no balance…).
      warnings: v.warnings,
    })),
  });
});
