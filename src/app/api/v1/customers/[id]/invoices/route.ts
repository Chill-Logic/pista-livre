import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toInvoiceDto } from "@/app/api/v1/invoices/invoice-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/customers/:id/invoices → {items: [NF], error}. Every NF of the
 * customer (read-through), any status — `rentalId: null` ones are loose and can
 * be linked (POST /invoices/:id/link). Asaas down → `items: []` + `error`.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.customers.getById(id); // 404
    try {
      const items = await container.billing.listInvoicesForCustomer(id);
      return NextResponse.json({ items: items.map(toInvoiceDto), error: null });
    } catch (e) {
      return NextResponse.json({ items: [], error: (e as Error).message || "Asaas indisponível" });
    }
  },
);
