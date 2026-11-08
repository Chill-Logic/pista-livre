import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { loadCustomerFinance } from "@/lib/customer-finance";
import { toPortalChargeDto } from "../me-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/me/charges → every charge billed to the customer (Asaas + manual),
 * with the same visibility rule as the portal home (`loadCustomerFinance`).
 */
export const GET = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const rentals = await container.rentals.listByCustomer(customer.id);
  const { chargeRows, docsByPayment } = await loadCustomerFinance(
    customer.id,
    rentals,
  );
  return NextResponse.json({
    items: chargeRows.map((row) => toPortalChargeDto(row, docsByPayment)),
  });
});
