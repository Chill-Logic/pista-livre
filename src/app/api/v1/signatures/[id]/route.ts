import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { signatureDetailById } from "../signature-write";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/signatures/:id → item + message, remindInterval, autoClose,
 * provider, blockers[] (only for DRAFT: what still prevents sending) and
 * signers[{id, name, email, phone, documentation (CPF), order, role, notify,
 * status, signedAt, customerId, userId}]. No provider ids, no provider config.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await signatureDetailById(id));
});

/**
 * PUT /api/v1/signatures/:id {name, message?, deadlineAt? (YYYY-MM-DD — end of
 * that day), remindInterval, autoClose} → detail. Configuration of a DRAFT
 * (the core refuses after sending).
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const deadline = typeof body.deadlineAt === "string" ? body.deadlineAt.trim() : "";
  if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
    throw new ValidationError("Dados inválidos", { deadlineAt: "Data inválida (use AAAA-MM-DD)" });
  }
  await container.signatureRequests.update(id, {
    name: String(body.name ?? ""),
    message: typeof body.message === "string" ? body.message.trim() || null : null,
    // A date gives only the day; end of day UTC so the deadline doesn't expire in the morning.
    deadlineAt: deadline ? new Date(`${deadline}T23:59:59.000Z`) : null,
    remindInterval: Number(body.remindInterval ?? 3),
    autoClose: body.autoClose === true,
  });
  return NextResponse.json(await signatureDetailById(id));
});

/** DELETE /api/v1/signatures/:id → 204. Deletes the request (the core says when it can't — e.g. already sent). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.signatureRequests.remove(id);
  return new Response(null, { status: 204 });
});
