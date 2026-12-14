import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { billAfterDueChange, billRental } from "@/infra/jobs/rent-billing.job";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readJson } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../billing/billing-view";
import { readDueChangeInput } from "./due-change-input";
import { dueChangeView } from "./due-change-view";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/due-change {ratePeriod (DAILY|WEEKLY|MONTHLY),
 * weekday? (0–6, weekly), monthDay? (monthly), rate} → {billing, billed, plan}.
 * IK. Changes the due day and/or cycle from the first day not yet charged
 * (never due in the past; with no rent charge yet, it may start at the count
 * start): one new segment marked as a cycle start. The old
 * cycle's piece until then goes out as its own prorated charge; nothing
 * already charged or closed moves. With auto-billing on, whatever is due now
 * goes out right away (`billed`). Preview first: GET .../due-change/preview.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = await readJson(req);
      const { plan, noRentCharge } = await dueChangeView(id, readDueChangeInput(body));
      await container.rentals.changeDue(id, plan);
      const rental = await container.rentals.getById(id);
      // Sem cobrança anterior, a série ainda não tem de onde seguir: emite o
      // que a troca deixou devido (e a 1ª guardada para depois sai de cena).
      const billed =
        rental.autoBillingEnabled && rental.status === "ACTIVE"
          ? noRentCharge
            ? await billAfterDueChange(rental, plan)
            : await billRental(rental)
          : 0;
      return NextResponse.json({ billing: await rentalBillingView(id), billed, plan });
    }, apiErrorResponse);
  },
);
