import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { supplierDetail } from "../../../supplier-detail";
import { amountFrom, vehicleSupplierOrFail } from "../../../supplier-write";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string; vehicleId: string }> };

/**
 * PUT /api/v1/suppliers/:id/vehicles/:vehicleId {monthlyAmount} → detail.
 * Links the vehicle (or updates its value): this per-vehicle value is what
 * counts in the projection. Only VEHICLE-scope suppliers (else 422).
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id, vehicleId } = await params;
  await vehicleSupplierOrFail(id);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const amount = amountFrom(body);
  if (!(await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } }))) {
    throw new ValidationError("Dados inválidos", { vehicleId: "Veículo não encontrado" });
  }
  await container.suppliers.link(id, vehicleId, amount);
  return NextResponse.json(await supplierDetail(id));
});

/** DELETE /api/v1/suppliers/:id/vehicles/:vehicleId → detail (unlinked; idempotent). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id, vehicleId } = await params;
  await container.suppliers.getById(id); // 404
  await container.suppliers.unlink(id, vehicleId);
  return NextResponse.json(await supplierDetail(id));
});
