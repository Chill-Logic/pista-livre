import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { prisma } from "@/infra/db/prisma";
import { activeRentalsWithoutSignedContract } from "@/infra/rentals/unsigned-contracts";
import { listRentalsSchema } from "@/core/rentals/rental.dto";
import { container } from "@/infra/container";
import {
  apiRoute,
  pageParams,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import { toRentalDetailDto, toRentalListDto } from "./rental-dto";
import { assertRentalRefs, pickRentalBody } from "./rental-write";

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

  const unsignedIds = new Set(
    (
      await activeRentalsWithoutSignedContract(
        prisma,
        page.items.filter((r) => r.status === "ACTIVE").map((r) => r.id),
      )
    ).map((r) => r.id),
  );

  return NextResponse.json({
    // Active rental with no signed contract: flagged on the list.
    items: page.items.map((rental) => ({
      ...toRentalListDto(rental),
      unsignedContract: unsignedIds.has(rental.id),
    })),
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
  });
});

/**
 * POST /api/v1/rentals {customerId, vehicleId, startDate, endDate?, rate,
 * ratePeriod, paymentMethod?, paymentWeekday?, cautionType?, cautionTotal?,
 * cautionInstallmentValue?, cautionWeekday?, cautionInstallments?,
 * rentBillingTiming?, notes?, status? (default DRAFT), source? (SYSTEM |
 * MANUAL = retroactive)} → 201 + the rental (detail shape).
 * SYSTEM + ACTIVE takes the vehicle (RENTED); any ACTIVE activates the customer.
 * Never turns on auto-billing nor emits a charge.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  await assertRentalRefs(body);
  const rental = await container.rentals.create(
    pickRentalBody(body, ["status", "source"]) as never,
  );
  return NextResponse.json(toRentalDetailDto(rental), { status: 201 });
});
