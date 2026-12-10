import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, matchesSearch, pageOf, preflight } from "@/lib/api-v1";
import { partnerDto, requirePartnerStaff } from "./partner-admin";

export const OPTIONS = preflight;

/**
 * GET /api/v1/partners?q=&active=true|false&page=&pageSize= → {items[{…partner,
 * contractCount, vehicleCount}], total, page, pageSize}, by name. `vehicleCount`
 * = motorcycles currently in an active contract.
 */
export const GET = apiRoute(async (req) => {
  await requirePartnerStaff(req);
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() || undefined;
  const active = url.searchParams.get("active");
  const [partners, contracts] = await Promise.all([container.partners.list(), container.partners.listContracts()]);
  const filtered = partners.filter(
    (p) =>
      (active == null || active === "" || String(p.active) === active) &&
      matchesSearch(q, p.name, p.tradeName, p.email, p.document),
  );
  const page = pageOf(filtered, url);
  return NextResponse.json({
    ...page,
    items: page.items.map((p) => {
      const own = contracts.filter((c) => c.partnerId === p.id);
      return {
        ...partnerDto(p),
        contractCount: own.length,
        vehicleCount: own
          .filter((c) => c.status === "ACTIVE")
          .reduce((n, c) => n + c.vehicles.filter((v) => !v.leftAt).length, 0),
      };
    }),
  });
});

/**
 * POST /api/v1/partners {name, tradeName?, documentType (CPF|CNPJ), document,
 * email, phone?, pixKey?, notes?, active?} → 201 + partner. Registered by the
 * staff (no self sign-up); access is given apart (PUT …/access).
 */
export const POST = apiRoute(async (req) => {
  await requirePartnerStaff(req);
  const body = await readJsonBody<never>(req); // the service validates it (zod)
  const partner = await container.partners.create(body);
  return NextResponse.json(partnerDto(partner), { status: 201 });
});
