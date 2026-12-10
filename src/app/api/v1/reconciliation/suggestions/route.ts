import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/v1/reconciliation/suggestions?de=&ate= (default: last 15 days) →
 * `{ period: {start, end}, error, warnings, suggestions: [{ credit: {key,
 * legacyKey, date, amount, payerName}, customer: {id, name}, confidence: high|medium, targets: [
 * {kind: "receipt", key, rentalId, rentalCode, plate} |
 * {kind: "settle", key, paymentId, rentalId, rentalCode, chargeAmount, dueDate, label, exact} ] }] }`.
 * Pix received in the Inter (not ours, not marked internal) matched by the
 * payer's NAME (the bank masks the CPF) to an open charge of the same value or
 * to a daily rental's "pix recebido". Only suggestions: accept with
 * POST /reconciliation/accept (records the bank line used — a line already
 * tied to a receipt/settlement never comes back); dismiss with
 * POST /reconciliation/dismissals. Bank down → `error`, empty list; statement
 * incomplete (no payers) → `warnings`. Staff.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const de = url.searchParams.get("de");
  const ate = url.searchParams.get("ate");
  const period =
    de && ate && ISO.test(de) && ISO.test(ate) ? { start: de, end: ate } : container.reconciliation.defaultPeriod();
  return NextResponse.json(await container.reconciliation.suggestions(period));
});
