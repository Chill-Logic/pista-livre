import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, matchesSearch, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toUserListDto } from "./user-dto";

export const OPTIONS = preflight;

/** GET /api/v1/users?q=&role=ADMIN|AGENT → { items: [{id, name, email, role, lastLoginAt, createdAt}] } */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const role = url.searchParams.get("role") || undefined;
  const q = url.searchParams.get("q")?.trim() || undefined;

  const users = (await container.users.list()).filter(
    (u) => (!role || u.role === role) && matchesSearch(q, u.name, u.email),
  );
  return NextResponse.json({ items: users.map(toUserListDto) });
});
