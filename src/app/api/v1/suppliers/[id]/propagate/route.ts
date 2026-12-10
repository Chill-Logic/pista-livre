import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { supplierDetail } from "../../supplier-detail";
import { amountFrom, vehicleSupplierOrFail } from "../../supplier-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/suppliers/:id/propagate {monthlyAmount, vehicleIds?} → detail.
 * Sets the value on the given LINKED vehicles — or on all of them when
 * `vehicleIds` is omitted. Ids not linked to this supplier → 422.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await vehicleSupplierOrFail(id);
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const amount = amountFrom(body);

    const linked = (await container.suppliers.linksBySupplier(id)).map((l) => l.vehicleId);
    let vehicleIds = linked;
    if (body.vehicleIds !== undefined) {
      vehicleIds = Array.isArray(body.vehicleIds) ? body.vehicleIds.map(String) : [];
      if (!vehicleIds.length) {
        throw new ValidationError("Dados inválidos", { vehicleIds: "Escolha ao menos um veículo" });
      }
      const stray = vehicleIds.filter((v) => !linked.includes(v));
      if (stray.length) {
        throw new ValidationError("Dados inválidos", {
          vehicleIds: "Há veículos que não estão vinculados a este fornecedor",
        });
      }
    }
    await container.suppliers.propagate(id, vehicleIds, amount);
    return NextResponse.json(await supplierDetail(id));
  },
);
