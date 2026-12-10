import { NextResponse } from "next/server";
import { rentSituation } from "@/core/rentals/rent-situation";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { NotFoundError, isDomainError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { partnerScope, visibleRentals } from "../../partner-portal";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ rentalId: string }> };

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * GET /api/v1/partner/rentals/:rentalId → {rental{id, code, status,
 * customerName, vehicleId, plate, vehicleLabel, startDate, endDate,
 * visibleFrom, visibleTo, rate, ratePeriod}, statement{situation{todayCycle{
 * state, start, end, due, period, amount, paid, missing}, lastPayment{at,
 * amount}, daysLate, lateSince, lateCycles, overdueAmount, balance, credit,
 * nextDue}, totalPaid, paidThrough, cycles[{start, end, due, period, state,
 * amount, paid, missing, paidLate}], payments[{paidAt, amount, kind}]} | null}.
 * The rent's statement CUT to the window in which the motorcycle was the
 * partner's — the same server math as the customer's statement; the customer's
 * own debts and data never come. 404 for a rental outside the partner's motorcycles.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { rentalId } = await params;
  const scope = await partnerScope(session.id, session.preview);
  const rental = (await visibleRentals(scope.windows, [...scope.vehicles.keys()])).find((r) => r.id === rentalId);
  if (!rental) throw new NotFoundError("Rental", rentalId);
  const vehicle = scope.vehicles.get(rental.vehicleId);

  let statement = null;
  try {
    const model = await container.rentStatements.buildModel(rentalId, {
      mode: "OLDEST",
      from: new Date(`${rental.visibleFrom}T00:00:00.000Z`),
      through: rental.visibleTo ? new Date(`${rental.visibleTo}T00:00:00.000Z`) : null,
    });
    const s = rentSituation(model.statement, todayCalendarInBrasilia());
    statement = {
      situation: {
        todayCycle: { ...s.todayCycle, start: day(s.todayCycle.start), end: day(s.todayCycle.end), due: day(s.todayCycle.due) },
        lastPayment: s.lastPayment ? { at: day(s.lastPayment.at), amount: s.lastPayment.amount } : null,
        daysLate: s.daysLate,
        lateSince: day(s.lateSince),
        lateCycles: s.lateCycles,
        overdueAmount: s.overdueAmount,
        balance: s.balance,
        credit: s.credit,
        nextDue: day(s.nextDue),
      },
      totalPaid: model.statement.totalPaid,
      paidThrough: day(model.statement.paidThrough),
      cycles: [...model.statement.cycles].reverse().map((c) => ({
        start: day(c.start),
        end: day(c.end),
        due: day(c.due),
        period: c.period,
        state: c.state,
        amount: c.amount,
        paid: c.paid,
        missing: c.missing,
        paidLate: c.paidLate,
      })),
      payments: [...model.statement.payments].reverse().map((p) => ({ paidAt: day(p.paidAt), amount: p.amount, kind: p.kind })),
    };
  } catch (error) {
    // No rent charge yet: no statement (not an error for the partner).
    if (!(isDomainError(error) && error.code === "VALIDATION_ERROR")) throw error;
  }

  return NextResponse.json({
    rental: { ...rental, plate: vehicle?.plate ?? null, vehicleLabel: vehicle?.label ?? null },
    statement,
  });
});
