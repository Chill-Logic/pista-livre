import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toUserDetailDto } from "../user-dto";

export const OPTIONS = preflight;

/** GET /api/v1/users/:id → user + cpf, birthDate, updatedAt (never the password hash). */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    return NextResponse.json(toUserDetailDto(await container.users.getById(id)));
  },
);
