import { NextResponse } from "next/server";
import {
  ANALYSIS_DIMENSIONS,
  analysisPeriodError,
  defaultAnalysisPeriod,
  type AnalysisDimension,
} from "@/core/analytics/maintenance-analysis";
import { ValidationError } from "@/core/shared/errors";
import { todayISOInBrasilia } from "@/core/shared/date";
import { loadMaintenanceAnalysis } from "@/infra/analytics/maintenance-analysis-source";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/maintenances/analysis?groupBy=&from=&to=&key=
 * O custo das manutenções agrupado por `groupBy` (vehicle, model, year, owner,
 * customer, rental, month, tenure, type, service, provider, payer; sem ele, só
 * os totais) no período (`from`/`to` YYYY-MM-DD; padrão: últimos 12 meses).
 * Cada linha traz as quatro réguas prontas: custo, R$/veículo-mês, R$/km e % da
 * receita. `key` = uma linha: devolve também as manutenções por trás dela.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const groupBy = url.searchParams.get("groupBy") || null;
  if (groupBy && !ANALYSIS_DIMENSIONS.includes(groupBy as AnalysisDimension)) {
    throw new ValidationError("Agrupamento inválido", { groupBy: "Agrupamento inválido" });
  }
  const fallback = defaultAnalysisPeriod(todayISOInBrasilia());
  const from = url.searchParams.get("from") || fallback.from;
  const to = url.searchParams.get("to") || fallback.to;
  const periodError = analysisPeriodError(from, to);
  if (periodError) throw new ValidationError(periodError, { from: periodError });

  const analysis = await loadMaintenanceAnalysis({
    dimension: groupBy as AnalysisDimension | null,
    from,
    to,
    groupKey: url.searchParams.get("key"),
  });
  return NextResponse.json(analysis);
});
