import { NextResponse } from "next/server";
import { ForbiddenError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { withSignatures } from "@/app/api/v1/document-dto";
import { stringList, toUserDetailDto } from "../user-dto";

export const OPTIONS = preflight;

/** GET /api/v1/users/:id → user + cpf, phone, birthDate, updatedAt, documents (never the password hash). */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const [user, documents] = await Promise.all([
      container.users.getById(id),
      container.documents.listByOwner("USER", id),
    ]);
    return NextResponse.json(await withSignatures(toUserDetailDto(user, documents)));
  },
);

/**
 * PUT /api/v1/users/:id {name, email, cpf, phone?, extraPhones? (admin only), birthDate?, role} → detail. ADMIN
 * edits anyone; AGENT only themselves (else 403) and can't change their own
 * role — the stored one is kept, whatever is sent (no self-promotion).
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const me = await requireBearerStaff(req);
    const { id } = await params;
    const isAdmin = me.role === "ADMIN";
    if (!isAdmin && me.id !== id) {
      throw new ForbiddenError("Você só pode editar a própria conta");
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const str = (k: string) => (body[k] == null ? "" : String(body[k]));
    const current = await container.users.getById(id); // 404
    const user = await container.users.update(id, {
      name: str("name"),
      email: str("email"),
      cpf: str("cpf"),
      // Left out = keeps the stored phone (old clients don't send it).
      phone: "phone" in body ? str("phone") : current.phone,
      // Other numbers answer the WhatsApp bot AS this person: only the admin sets
      // them (left out, or sent by an agent = the stored ones are kept).
      extraPhones: isAdmin && "extraPhones" in body ? stringList(body.extraPhones) : undefined,
      birthDate: str("birthDate"),
      role: (isAdmin ? body.role : current.role) as never,
    });
    const documents = await container.documents.listByOwner("USER", id);
    return NextResponse.json(await withSignatures(toUserDetailDto(user, documents)));
  },
);

/**
 * DELETE /api/v1/users/:id → 204. ADMIN deletes anyone; AGENT only themselves
 * (403). Deleting yourself ends your token at once (identity is re-read per
 * request). The LAST admin can't be deleted (422) — nobody could manage users
 * anymore; the gestão doesn't guard this, the v1 does.
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const me = await requireBearerStaff(req);
    const { id } = await params;
    if (me.role !== "ADMIN" && me.id !== id) {
      throw new ForbiddenError("Você só pode excluir a própria conta");
    }
    const target = await container.users.getById(id); // 404
    if (target.role === "ADMIN") {
      const admins = (await container.users.list()).filter((u) => u.role === "ADMIN");
      if (admins.length <= 1) {
        throw new ValidationError("Não é possível excluir o único administrador");
      }
    }
    // The user's papers go with them (otherwise orphan files).
    for (const doc of await container.documents.listByOwner("USER", id)) {
      await container.documents.delete(doc.id);
    }
    await container.users.delete(id);
    return new Response(null, { status: 204 });
  },
);
