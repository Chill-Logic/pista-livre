import { NextResponse } from "next/server";
import { listCustomersSchema } from "@/core/customers/customer.dto";
import { container } from "@/infra/container";
import {
  apiRoute,
  pageParams,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import { toCustomerListDto } from "./customer-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/customers?page=&pageSize=&q=&status=<all|active|prospect>&test=<real|test|all>
 * Same defaults as the gestão list: test customers hidden unless asked.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const page = await container.customers.list(
    parseQuery(
      listCustomersSchema,
      {
        ...pageParams(url),
        statusFilter: url.searchParams.get("status") || undefined,
        testFilter: url.searchParams.get("test") || undefined,
      },
      { statusFilter: "status", testFilter: "test" },
    ),
  );

  return NextResponse.json({
    items: page.items.map(toCustomerListDto),
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
  });
});
