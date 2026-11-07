import { NextResponse } from "next/server";
import { listRentalsSchema } from "@/core/rentals/rental.dto";
import { container } from "@/infra/container";
import {
  apiRoute,
  pageParams,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import { toRentalListDto } from "./rental-dto";

export const OPTIONS = preflight;

/** GET /api/v1/rentals?page=&pageSize=&q=&status=<RentalStatus> */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const page = await container.rentals.list(
    parseQuery(listRentalsSchema, {
      ...pageParams(url),
      status: url.searchParams.get("status") || undefined,
    }),
  );

  return NextResponse.json({
    items: page.items.map(toRentalListDto),
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
  });
});
