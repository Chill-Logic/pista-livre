import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { STATEMENT_SOURCES, type StatementSourceKind } from "@/core/statements/statement.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { statementSourceLabel } from "@/lib/labels";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/v1/finance/statement/exports → {items[{id, source, startDate,
 * endDate, exportedAt, fileName, rowCount, size, createdByName}]}: the saved
 * exports (last 50) — download the SAME file again via GET .../exports/:id.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const items = await container.statements.listExports();
  return NextResponse.json({
    items: items.map((e) => ({
      id: e.id,
      source: e.source,
      startDate: e.startDate,
      endDate: e.endDate,
      exportedAt: e.exportedAt,
      fileName: e.fileName,
      rowCount: e.rowCount,
      size: e.size,
      createdByName: e.createdByName,
    })),
  });
});

/**
 * POST /api/v1/finance/statement/exports {sources: ("ASAAS"|"INTER")[], start,
 * end (YYYY-MM-DD)} → 201 {files[{id, fileName}], failures[{source, label,
 * message}]}. IK. One .xlsx PER source (our description beside the bank's,
 * the "transferência interna" column and the period's closing), saved — not
 * regenerated on download. Sources are independent: one bank down comes back in
 * `failures` without voiding the other; 502 only when NONE came out.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return idempotent(req, staff.id, async () => {
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const sources = (Array.isArray(body.sources) ? body.sources : [])
      .map((s) => String(s).toUpperCase())
      .filter((s, i, all) => all.indexOf(s) === i);
    if (!sources.length || sources.some((s) => !STATEMENT_SOURCES.includes(s as StatementSourceKind))) {
      throw new ValidationError("Dados inválidos", { sources: "Escolha a(s) origem(ns): ASAAS e/ou INTER" });
    }
    const start = String(body.start ?? "").trim();
    const end = String(body.end ?? "").trim();
    if (!ISO.test(start)) throw new ValidationError("Dados inválidos", { start: "Informe o início" });
    if (!ISO.test(end)) throw new ValidationError("Dados inválidos", { end: "Informe o fim" });
    const { exports, failures } = await container.statements.export({
      sources: sources as StatementSourceKind[],
      period: { start, end },
      userId: staff.id,
      userName: staff.name,
    });
    return NextResponse.json(
      {
        files: exports.map((e) => ({ id: e.id, fileName: e.fileName })),
        failures: failures.map((f) => ({
          source: f.source,
          label: statementSourceLabel(f.source),
          message: f.message,
        })),
      },
      { status: 201 },
    );
  }, apiErrorResponse);
});
