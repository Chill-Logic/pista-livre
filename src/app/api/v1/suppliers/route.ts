import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { loadFx } from "@/app/api/v1/payment-cards/payment-card-dto";
import { toBrl } from "@/core/exchange-rates/fx";
import { supplierBaseDto, supplierDetail } from "./supplier-detail";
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
 * → {items:[{id, name, scope, monthlyAmount, monthlyAmountBrl, currency,
 * conversion, paymentMethod, paymentCard, active, billing, dueDay, startsOn,
 * endsOn, vehicleCount, currentMonthly, currentMonthlyBrl, createdAt}], total,
 * page, pageSize}. Amounts are in `currency`; the `…Brl` ones in reais
 * (today's rate + the card's surcharge; null = no rate yet), `conversion` says
 * which (null when BRL).
 * COMPANY: `monthlyAmount` is the fixed monthly cost. VEHICLE: it's only the
 * base used when linking — what counts is the per-vehicle value, summed in
 * `currentMonthly` (the real monthly weight of the cost, both scopes).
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
  const [links, fx] = await Promise.all([
    Promise.all(
      page.items.map((s) =>
        s.scope === "VEHICLE" ? container.suppliers.linksBySupplier(s.id) : [],
      ),
    ),
    loadFx(),
  ]);

  return NextResponse.json({
    ...page,
    items: page.items.map((s, i) => {
      const currentMonthly =
        s.scope === "COMPANY"
          ? s.monthlyAmount
          : Math.round(
              links[i].filter((l) => l.active).reduce((sum, l) => sum + l.monthlyAmount, 0) * 100,
            ) / 100;
      return {
        ...supplierBaseDto(s, fx),
        vehicleCount: links[i].length,
        currentMonthly,
        currentMonthlyBrl: toBrl(fx.table, currentMonthly, s),
      };
    }),
  });
});

/**
 * POST /api/v1/suppliers {name, scope (COMPANY|VEHICLE), monthlyAmount,
 * active?, billing? (SINGLE|PER_VEHICLE), dueDay? (1–31), startsOn? (YYYY-MM),
 * endsOn? (YYYY-MM), currency? (BRL|USD|EUR), paymentMethod? (PIX|BOLETO|
 * CREDIT_CARD|DEBIT_CARD|AUTO_DEBIT|TRANSFER|CASH|null), paymentCardId? (only
 * by card)} → 201 + detail. COMPANY: the amount is the fixed monthly cost.
 * VEHICLE: it's the base suggested when linking a vehicle.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const s = await container.suppliers.create(readSupplierBody(body));
  return NextResponse.json(await supplierDetail(s.id), { status: 201 });
});
