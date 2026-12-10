import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * PATCH /api/v1/customers/:id/flags {isTest?, excludeFromMetrics?} → {isTest,
 * excludeFromMetrics}. "Cliente de teste" (out of everything that counts) and
 * "Fora das métricas" (his charges leave the delinquency). Send at least one.
 */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const hasTest = typeof body.isTest === "boolean";
    const hasMetrics = typeof body.excludeFromMetrics === "boolean";
    if (!hasTest && !hasMetrics) {
      throw new ValidationError("Envie isTest e/ou excludeFromMetrics (booleanos)");
    }
    if (hasTest) await container.customers.setTest(id, body.isTest as boolean); // 404
    if (hasMetrics) await container.customers.setExcludeFromMetrics(id, body.excludeFromMetrics as boolean);
    const c = await container.customers.getById(id);
    return NextResponse.json({ isTest: c.isTest, excludeFromMetrics: c.excludeFromMetrics });
  },
);
