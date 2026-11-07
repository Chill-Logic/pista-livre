import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import {
  decodeProjectionState,
  encodeProjectionState,
  projectOperation,
} from "@/core/projections/projection";
import { loadProjectionSeed } from "../projection-seed";

export const OPTIONS = preflight;

/**
 * GET /api/v1/projections/seed?sim= → {vehicles[{id, label, plate, rented,
 * weeklyRent, supplierMonthly, financings[{monthly, remaining}]}],
 * defaults{rent, maint, company, months}, companySuppliersMonthly,
 * companyDebtsMonthly, worstVehicle{label, plate, totalCost, months}|null,
 * state, sim, totals}.
 *
 * `state` is the seeded scenario, or the one in `?sim=` (the same link the Next
 * screen shares; a broken link falls back to the seed). `totals` is
 * `projectOperation` over it — the math lives on the server, the SPA never
 * reimplements it (edits go through POST /projections/compute).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const sim = new URL(req.url).searchParams.get("sim") || undefined;
  const seed = await loadProjectionSeed();
  const state = decodeProjectionState(sim, seed.vehicles, seed.defaults);
  return NextResponse.json({
    ...seed,
    state,
    sim: encodeProjectionState(state),
    totals: projectOperation(state, seed.vehicles),
  });
});
