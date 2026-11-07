import { NextResponse } from "next/server";
import * as labels from "@/lib/labels";
import { apiRoute, preflight } from "@/lib/api-v1";

export const OPTIONS = preflight;

// Every `*_LABELS` map of lib/labels.ts, keyed by its name — the PT labels of
// the domain's English codes, from the same source the gestão uses. Public
// (no data, just vocabulary), so the SPA can load it before login.
const LABEL_MAPS = Object.fromEntries(
  Object.entries(labels).filter(
    ([name, value]) =>
      name.endsWith("_LABELS") && typeof value === "object" && value !== null,
  ),
);

/** GET /api/v1/labels → { RENTAL_STATUS_LABELS: {ACTIVE:"Ativa", …}, … } */
export const GET = apiRoute(async () =>
  NextResponse.json(LABEL_MAPS, {
    headers: { "Cache-Control": "public, max-age=300" },
  }),
);
