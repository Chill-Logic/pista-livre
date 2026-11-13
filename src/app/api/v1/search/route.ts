import { NextResponse } from "next/server";
import { isSearchEntityType, type SearchEntityType } from "@/core/search/search-entry";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/search?q=&types=rental,payment&perGroup=5 — the universal
 * search (Ctrl+K) of the gestão. Recognized patterns (plate, LOC-, CPF via
 * blind index, phone, e-mail, R$ value, dd/mm date, pix E2E) come first as
 * the "shortcut" group; then text matches grouped by kind (locações ›
 * cobranças › clientes › veículos › …) and up to 3 sections of the manual.
 * → `{ query, patterns, groups: [{key,label,items,total}], guide: [{id,title,text}] }`.
 * Unknown `types` are ignored. Staff only.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const types = (url.searchParams.get("types") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter((t): t is SearchEntityType => isSearchEntityType(t));
  const perGroup = Number(url.searchParams.get("perGroup")) || undefined;
  const result = await container.search.search({
    q: url.searchParams.get("q") ?? "",
    types: types.length ? types : undefined,
    perGroup,
  });
  return NextResponse.json(result);
});
