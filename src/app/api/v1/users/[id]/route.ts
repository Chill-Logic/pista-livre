import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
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
 * role — the stored one is kept, whatever is sent (no self-promotion). The only
 * admin can't take their own ADMIN role away (422).
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const me = await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const str = (k: string) => (body[k] == null ? "" : String(body[k]));
    const current = await container.users.getById(id); // 404
    // Who may change what (self/admin, role, extra numbers, last admin) is the service's.
    const user = await container.users.update(
      id,
      {
        name: str("name"),
        email: str("email"),
        cpf: str("cpf"),
        // Left out = keeps the stored phone (old clients don't send it).
        phone: "phone" in body ? str("phone") : current.phone,
        extraPhones: "extraPhones" in body ? stringList(body.extraPhones) : undefined,
        birthDate: str("birthDate"),
        role: body.role as never,
      },
      me,
    );
    const documents = await container.documents.listByOwner("USER", id);
    return NextResponse.json(await withSignatures(toUserDetailDto(user, documents)));
  },
);

/**
 * DELETE /api/v1/users/:id → 204. ADMIN deletes anyone; AGENT only themselves
 * (403). Deleting yourself ends your token at once (identity is re-read per
 * request). The LAST admin can't be deleted (422) — nobody could manage users
 * anymore.
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const me = await requireBearerStaff(req);
    const { id } = await params;
    const documents = await container.documents.listByOwner("USER", id);
    await container.users.delete(id, me); // 403 / 404 / 422 (last admin)
    // The user's papers go with them (otherwise orphan files).
    for (const doc of documents) {
      await container.documents.delete(doc.id);
    }
    return new Response(null, { status: 204 });
  },
);
