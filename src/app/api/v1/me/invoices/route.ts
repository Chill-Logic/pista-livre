import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { loadCustomerFinance } from "@/lib/customer-finance";

export const OPTIONS = preflight;

/** GET /api/v1/me/invoices → the customer's AUTHORIZED invoices only. */
export const GET = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const rentals = await container.rentals.listByCustomer(customer.id);
  const { authorizedInvoices, rentalCodeById } = await loadCustomerFinance(
    customer.id,
    rentals,
  );
  return NextResponse.json({
    items: authorizedInvoices.map((i) => ({
      id: i.id,
      number: i.number,
      value: i.value,
      serviceDescription: i.serviceDescription,
      effectiveDate: i.effectiveDate,
      pdfUrl: i.pdfUrl,
      rentalCode: i.externalReference
        ? (rentalCodeById.get(i.externalReference) ?? null)
        : null,
    })),
  });
});
