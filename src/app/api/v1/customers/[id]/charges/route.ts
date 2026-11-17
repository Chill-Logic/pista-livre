import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtos } from "@/app/api/v1/charges/charge-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/customers/:id/charges → {items: [Cobrança]}: OUR charges of the
 * customer (both channels, with or without rental — including the manual
 * standalone ones, which appear nowhere else), same item as
 * GET /rentals/:id/charges. The Asaas side (incl. charges created outside the
 * system) is GET /customers/:id/asaas-charges — `paymentId` there = `id` here.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.customers.getById(id); // 404
    const charges = await container.billing.listChargesForCustomerWithPix(id);
    return NextResponse.json({ items: await chargeDtos(charges) });
  },
);
