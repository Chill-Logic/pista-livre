import { ForbiddenError, isDomainError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/users/:id/password {currentPassword, newPassword (≥ 8)} → 204.
 * Your own: confirm with your current password. ADMIN resetting someone else's
 * confirms with THEIR OWN current password (the actor authenticates). AGENT on
 * someone else → 403. Wrong current password → 422 `fields.currentPassword`.
 * Note: existing tokens stay valid until they expire (see handoff, revocation).
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const me = await requireBearerStaff(req);
    const { id } = await params;
    if (me.id !== id && me.role !== "ADMIN") {
      throw new ForbiddenError("Você só pode alterar a própria senha");
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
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
    return new Response(null, { status: 204 });
  },
);
