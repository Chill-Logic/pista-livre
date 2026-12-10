import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { assertAdmin } from "@/core/users/user-policy";
import { container } from "@/infra/container";
import {
  apiRoute,
  matchesSearch,
  pageOf,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import { stringList, toUserDetailDto, toUserListDto } from "./user-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/users?q=&role=ADMIN|AGENT&page=&pageSize= → { items: [{id, name,
 * email, role, lastLoginAt, createdAt}], total, page, pageSize }
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const role = url.searchParams.get("role") || undefined;
  const q = url.searchParams.get("q")?.trim() || undefined;

  const users = (await container.users.list()).filter(
    (u) => (!role || u.role === role) && matchesSearch(q, u.name, u.email),
  );
  const page = pageOf(users, url);
  return NextResponse.json({ ...page, items: page.items.map(toUserListDto) });
});

/**
 * POST /api/v1/users {name, email, cpf, phone?, extraPhones?, birthDate?, password (≥ 8), role
 * (ADMIN|AGENT)} → 201 + detail. ADMIN only (else 403). E-mail taken → 409
 * `fields.email`. A phone that is already another user's → 409 `fields.phone` /
 * `fields.extraPhones`.
 */
export const POST = apiRoute(async (req) => {
  const me = await requireBearerStaff(req);
  assertAdmin(me, "Apenas administradores criam usuários");
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const str = (k: string) => (body[k] == null ? "" : String(body[k]));
  const user = await container.users.create({
    name: str("name"),
    email: str("email"),
    cpf: str("cpf"),
    phone: str("phone"),
    extraPhones: stringList(body.extraPhones),
    birthDate: str("birthDate"),
    password: str("password"),
    role: body.role as never,
  });
  return NextResponse.json(toUserDetailDto(user), { status: 201 });
});
