import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { supplierDetail } from "./supplier-detail";
import { readSupplierBody } from "./supplier-write";
import {
  apiRoute,
  matchesSearch,
  pageOf,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/suppliers?scope=COMPANY|VEHICLE&active=true|false&q=&page=&pageSize=
 * → {items:[{id, name, scope, monthlyAmount, active, vehicleCount, createdAt}],
 * total, page, pageSize}.
 * COMPANY: `monthlyAmount` is the fixed monthly cost. VEHICLE: it's only the
 * base used when linking — what counts is the per-vehicle value (see detail).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") || undefined;
  const active = url.searchParams.get("active");
  const q = url.searchParams.get("q")?.trim() || undefined;

  const suppliers = (await container.suppliers.list()).filter(
    (s) =>
      (!scope || s.scope === scope) &&
      (active == null || String(s.active) === active) &&
      matchesSearch(q, s.name),
  );
  // Links only for the page shown (one query per VEHICLE supplier).
  const page = pageOf(suppliers, url);
  const links = await Promise.all(
    page.items.map((s) =>
      s.scope === "VEHICLE" ? container.suppliers.linksBySupplier(s.id) : [],
    ),
  );

  return NextResponse.json({
    ...page,
    items: page.items.map((s, i) => ({
      id: s.id,
      name: s.name,
      scope: s.scope,
      monthlyAmount: s.monthlyAmount,
      active: s.active,
      vehicleCount: links[i].length,
      createdAt: s.createdAt,
    })),
  });
});

/**
 * POST /api/v1/suppliers {name, scope (COMPANY|VEHICLE), monthlyAmount,
 * active?} → 201 + detail. COMPANY: the amount is the fixed monthly cost.
 * VEHICLE: it's the base suggested when linking a vehicle.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await container.suppliers.create(readSupplierBody(body));
  return NextResponse.json(await supplierDetail(s.id), { status: 201 });
});
