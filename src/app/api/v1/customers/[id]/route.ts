import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toRentalListDto } from "../../rentals/rental-dto";
import { toCustomerDetailDto } from "../customer-dto";

export const OPTIONS = preflight;

/** GET /api/v1/customers/:id → record + rentals + documents. */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const customer = await container.customers.getById(id); // 404 if missing

    const [rentals, documents] = await Promise.all([
      container.rentals.listByCustomer(id),
      container.documents.listByOwner("CUSTOMER", id),
    ]);

    return NextResponse.json({
      ...toCustomerDetailDto(customer),
      rentals: rentals.map(toRentalListDto),
      documents: documents.map((d) => ({
        id: d.id,
        category: d.category ? { name: d.category.name } : null,
        fileName: d.filename,
        contentType: d.contentType,
        size: d.size,
        url: d.url,
        createdAt: d.createdAt,
      })),
    });
  },
);
