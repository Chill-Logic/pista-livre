import { z } from "zod";
import { container } from "@/infra/container";
import { projectionSeed } from "@/core/projections/projection-report.service";

/**
 * Real fleet + defaults the simulator starts from — the SAME seed the Next
 * screen and the accountant's PDF use (`projectionSeed`), plus the context the
 * screen shows next to the inputs.
 */
export async function loadProjectionSeed() {
  const dashboard = await container.analytics.getDashboard();
  return {
    ...projectionSeed(dashboard),
    companySuppliersMonthly: dashboard.companyMonthlySuppliers,
    companyDebtsMonthly: dashboard.companyMonthlyDebts,
    worstVehicle: dashboard.conservative.worstVehicle,
  };
}

const money = z.number().finite().min(0);
const row = {
  active: z.boolean(),
  rent: money,
  maint: money,
  suppliers: money,
  finance: money,
  financeMonths: z.number().finite().min(0).nullable(),
};

/** `ProjectionState` as the SPA posts it (the same shape `state` comes back in). */
export const projectionStateSchema = z.object({
  rent: money,
  maint: money,
  company: money,
  months: z.number().int().min(1).max(120),
  rows: z.array(z.object({ id: z.string().min(1), ...row })).max(500),
  extras: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(120),
        qty: z.number().int().min(1).max(1000),
        ...row,
      }),
    )
    .max(100),
});
