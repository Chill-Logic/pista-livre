import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toPublicBlockDto } from "../lead-block";

export const OPTIONS = preflight;

/** GET /api/v1/crm/public-blocks → {items: [...]}: every active block on the public forms. */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const blocks = await container.publicBlocks.listActive();
  return NextResponse.json({ items: blocks.map(toPublicBlockDto) });
});
