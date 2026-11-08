import { NextResponse } from "next/server";
import {
  missingItemLabels,
  REIMBURSEMENT_MISSING_ITEMS,
} from "@/core/reimbursements/reimbursement.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const CODES = new Set<string>(REIMBURSEMENT_MISSING_ITEMS.map((i) => i.code));

/**
 * POST /api/v1/reimbursements/:id/reject {missing?: code[], note?} → {id,
 * status, staffNote, reviewedAt}. Same note the gestão composes ("Faltou: Recibo,
 * Nota fiscal — <note>"), which the customer sees and can fix and ask again.
 * Only PENDING requests (else 422). No money moves.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const missing = Array.isArray(body.missing) ? body.missing.map(String) : [];
    const unknown = missing.filter((c) => !CODES.has(c));
    if (unknown.length) {
      throw new ValidationError("Dados inválidos", {
        missing: `Item desconhecido: ${unknown.join(", ")}`,
      });
    }
    const note = typeof body.note === "string" ? body.note.trim() : "";

    const labels = missingItemLabels(missing);
    const parts: string[] = [];
    if (labels.length) parts.push(`Faltou: ${labels.join(", ")}`);
    if (note) parts.push(note);
    const composed = parts.join(" — ");
    if (composed.length < 3) {
      const message = "Informe o que faltou ou o motivo da recusa";
      throw new ValidationError(message, { note: message });
    }

    const r = await container.reimbursements.reject(id, staff.id, composed);
    return NextResponse.json({
      id: r.id,
      status: r.status,
      staffNote: r.staffNote,
      reviewedAt: r.reviewedAt,
    });
  },
);
