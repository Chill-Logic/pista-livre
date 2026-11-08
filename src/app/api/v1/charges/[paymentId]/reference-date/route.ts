import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtoById } from "../../charge-dto";
import { optIsoDate, readJson } from "../../charge-write";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/charges/:paymentId/reference-date {referenceDate: YYYY-MM-DD|null}
 * → charge DTO. "Referente a" of a RENT charge — ours only (Asaas doesn't know
 * it), editable even when paid. Equal to the due date (or null) clears it.
 */
export const PUT = apiRoute<{ params: Promise<{ paymentId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { paymentId } = await params;
    const body = await readJson(req);
    await container.billing.getCharge(paymentId); // 404
    await container.billing.setChargeReferenceDate(
      paymentId,
      optIsoDate(body.referenceDate, "referenceDate"),
    );
    return NextResponse.json(await chargeDtoById(paymentId));
  },
);
