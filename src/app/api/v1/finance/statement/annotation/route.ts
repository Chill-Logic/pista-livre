import { STATEMENT_SOURCES, type StatementSourceKind } from "@/core/statements/statement.entity";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * PATCH /api/v1/finance/statement/annotation {source (ASAAS|INTER),
 * transactionKey, legacyKey?, note?, internal?, date?, amount?,
 * originalDescription?} → 204. Our annotation of ONE statement line, matched
 * by `transactionKey` (the line's `key` in GET /finance/statement). Send the
 * line's `legacyKey` too when it has one: a note saved under the old composite
 * key moves to the stable key instead of becoming a second note. `note`: our description ("" deletes
 * it; ≤ 500 chars). `internal`: true/false marks a transfer between OUR accounts
 * (out of the period totals, reported apart) — independent of the note. Send at
 * least one of them. `date`/`amount`/`originalDescription` are the line's
 * snapshot for audit (send them as GET returned). Statement stays read-through.
 */
export const PATCH = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const source = String(body.source ?? "").toUpperCase() as StatementSourceKind;
  if (!STATEMENT_SOURCES.includes(source)) {
    throw new ValidationError("Dados inválidos", { source: "Origem inválida" });
  }
  const hasNote = typeof body.note === "string";
  const hasInternal = typeof body.internal === "boolean";
  if (!hasNote && !hasInternal) {
    throw new ValidationError("Envie a descrição (note) ou a marca (internal)");
  }
  const amount = body.amount == null ? null : Number(body.amount);
  const ref = {
    source,
    transactionKey: String(body.transactionKey ?? ""),
    legacyKey: typeof body.legacyKey === "string" ? body.legacyKey.slice(0, 500) : null,
    transactionDate: typeof body.date === "string" ? body.date.trim() || null : null,
    amount: amount != null && Number.isFinite(amount) ? amount : null,
    originalDescription:
      typeof body.originalDescription === "string"
        ? body.originalDescription.trim() || null
        : null,
    userId: staff.id,
  };
  if (!ref.transactionKey.trim()) {
    throw new ValidationError("Dados inválidos", { transactionKey: "Lançamento inválido" });
  }

  if (hasNote) await container.statements.saveNote({ ...ref, note: body.note as string });
  if (hasInternal) {
    await container.statements.setInternal({ ...ref, internal: body.internal as boolean });
  }
  return new Response(null, { status: 204 });
});
