import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import {
  encodeProjectionState,
  projectOperation,
} from "@/core/projections/projection";
import { loadProjectionSeed, projectionStateSchema } from "../projection-seed";

export const OPTIONS = preflight;

/**
 * POST /api/v1/projections/compute {state} → {state, sim, totals}. Pure math,
 * nothing is saved: the SPA posts the edited scenario and gets the numbers and
 * the shareable `?sim=` (also what GET /projections/report reads). Rows whose
 * vehicle left the fleet are dropped, like the `?sim=` decoder does.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as { state?: unknown };
  const parsed = projectionStateSchema.parse(body.state ?? {});
  const { vehicles } = await loadProjectionSeed();
  const fleet = new Set(vehicles.map((v) => v.id));
  const state = { ...parsed, rows: parsed.rows.filter((r) => fleet.has(r.id)) };
  return NextResponse.json({
    state,
    sim: encodeProjectionState(state),
    totals: projectOperation(state, vehicles),
  });
});
