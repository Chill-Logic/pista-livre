import { ForbiddenError, isDomainError, ValidationError } from "@/core/shared/errors";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { NextResponse } from "next/server";
import { apiRoute, issueApiToken, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/users/:id/password {currentPassword, newPassword (≥ 8)}.
 * Your own: confirm with your current password → 200 {token} (every older
 * Bearer of yours is revoked, this one replaces it). ADMIN resetting someone
 * else's confirms with THEIR OWN current password → 204 (that user's tokens are
 * revoked). AGENT on someone else → 403. Wrong current password → 422
 * `fields.currentPassword`.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const me = await requireBearerStaff(req);
    const { id } = await params;
    if (me.id !== id && me.role !== "ADMIN") {
      throw new ForbiddenError("Você só pode alterar a própria senha");
    }
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    try {
      await container.users.updatePassword({
        actorId: me.id,
        targetId: id,
        currentPassword: body.currentPassword == null ? "" : String(body.currentPassword),
        newPassword: body.newPassword == null ? "" : String(body.newPassword),
      });
    } catch (error) {
      if (isDomainError(error) && error.message === "Senha atual incorreta") {
        throw new ValidationError(error.message, { currentPassword: error.message });
      }
      throw error;
    }
    if (me.id !== id) return new Response(null, { status: 204 });
    return NextResponse.json({ token: await issueApiToken("user", me.id, me.role) });
  },
);
