import {
  ISSUABLE_PAYMENT_PURPOSES,
  type PaymentPurpose,
} from "@/core/payments/payment.entity";
import { readJsonBody } from "@/lib/read-json-body";
import type { PaymentMethod } from "@/core/ports/payment-gateway.port";
import { ValidationError } from "@/core/shared/errors";

/**
 * Body readers for the charge writes. Every 422 names its field (`fields`),
 * including list items as `items.<i>.<field>` so the SPA marks the right row.
 * Messages are the gestão's.
 */

export type Body = Record<string, unknown>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function readJson(req: Request): Promise<Body> {
  return (await readJsonBody(req)) as Body;
}

function fail(field: string, message: string): never {
  throw new ValidationError(message, { [field]: message });
}

/** A positive amount (accepts "120.50"). */
export function money(value: unknown, field: string, message = "Informe um valor maior que zero"): number {
  const n = typeof value === "string" ? Number(value.replace(",", ".")) : Number(value);
  if (!Number.isFinite(n) || n <= 0) fail(field, message);
  return Math.round(n * 100) / 100;
}

/** YYYY-MM-DD (a calendar date), or 422. */
export function isoDate(value: unknown, field: string, message: string): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (!ISO_DATE.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) fail(field, message);
  return s;
}

/** Optional YYYY-MM-DD: absent/"" → null. */
export function optIsoDate(value: unknown, field: string): string | null {
  if (value == null || value === "") return null;
  return isoDate(value, field, "Data inválida (use AAAA-MM-DD)");
}

export function method(value: unknown, field = "method"): PaymentMethod {
  const v = String(value ?? "PIX").toUpperCase();
  if (v !== "PIX" && v !== "BOLETO") fail(field, "Forma de pagamento inválida");
  return v as PaymentMethod;
}

export function purpose(value: unknown, field = "purpose"): PaymentPurpose {
  const v = String(value ?? "OTHER").toUpperCase();
  if (!(ISSUABLE_PAYMENT_PURPOSES as readonly string[]).includes(v)) fail(field, "Finalidade inválida");
  return v as PaymentPurpose;
}

/** Fine/interest override: a finite ≥ 0 number, absent → undefined (house default). */
export function percent(value: unknown, field: string): number | undefined {
  if (value == null || value === "") return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) fail(field, "Percentual inválido");
  return n;
}

export function optText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** `items[]` of a batch: each `{amount, dueDate, label?}`, errors as `items.<i>.<field>`. */
export function readItems(value: unknown): { amount: number; dueDate: string; label: string | null }[] {
  if (!Array.isArray(value) || value.length === 0) fail("items", "Informe ao menos uma parcela");
  return value.map((raw, i) => {
    const it = (raw ?? {}) as Body;
    return {
      amount: money(it.amount, `items.${i}.amount`),
      dueDate: isoDate(it.dueDate, `items.${i}.dueDate`, "Informe o vencimento"),
      label: optText(it.label),
    };
  });
}

/** Paid (RECEIVED/CONFIRMED) — the state that locks value/due date. */
export function isPaidStatus(status: string): boolean {
  return status === "RECEIVED" || status === "CONFIRMED";
}

/**
 * Emits a batch one item at a time — each item is independent at the provider,
 * so a failure halfway must not lose what already went out. All created → 201
 * {created}; some → 207 {code:"PARTIAL", created, failed[{index, code,
 * message}]}; none → the first error is thrown (502/422 like a single one).
 * A NOT_RECORDED stops the batch: the next items would hit the same database.
 */
export async function emitBatch<I, R>(
  items: I[],
  emit: (item: I, index: number) => Promise<R>,
): Promise<{ status: 201 | 207; body: Record<string, unknown> }> {
  const created: R[] = [];
  const failed: { index: number; code: string; message: string }[] = [];
  let firstError: unknown = null;
  for (const [index, item] of items.entries()) {
    try {
      created.push(await emit(item, index));
    } catch (error) {
      firstError ??= error;
      const e = error as { code?: string; message?: string };
      failed.push({
        index,
        code: typeof e.code === "string" ? e.code : "INTERNAL_ERROR",
        message: e.message ?? "Algo deu errado",
      });
      if (e.code === "NOT_RECORDED") break;
    }
  }
  if (!created.length && firstError) throw firstError;
  return failed.length
    ? { status: 207, body: { code: "PARTIAL", created, failed } }
    : { status: 201, body: { created } };
}

/** `failed[].index` is the position in what was emitted — report the one the SPA sent. */
export function remapFailed(out: Record<string, unknown>, todo: { index: number }[]): void {
  const failed = out.failed as { index: number }[] | undefined;
  for (const f of failed ?? []) f.index = todo[f.index].index;
}
