import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/search/reindex — re-syncs the search index now (idempotent:
 * only what changed is written) and pulls pending PDF texts.
 * → `{ written, removed, total, ms, pdfs }`. Staff only; normally never
 * needed (writes and a 5-minute timer keep it fresh).
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const pdfs = await container.documentTexts.run();
  const result = await container.searchIndex.sync();
  return NextResponse.json({ ...result, pdfs });
});
