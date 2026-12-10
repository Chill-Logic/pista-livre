import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { listCustomersSchema } from "@/core/customers/customer.dto";
import { container } from "@/infra/container";
import {
  apiRoute,
  pageParams,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import { toCustomerDetailDto, toCustomerListDto } from "./customer-dto";
import { readCustomerBody, syncCustomerToAsaas } from "./customer-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/customers?page=&pageSize=&q=&status=<all|active|prospect>&test=<real|test|all>&app=<pwa|browser>
 * Same defaults as the gestão list: test customers hidden unless asked.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const page = await container.customers.list(
    parseQuery(
      listCustomersSchema,
      {
        ...pageParams(url),
        statusFilter: url.searchParams.get("status") || undefined,
        testFilter: url.searchParams.get("test") || undefined,
        appFilter: url.searchParams.get("app") || undefined,
      },
      { statusFilter: "status", testFilter: "test", appFilter: "app" },
    ),
  );

  return NextResponse.json({
    items: page.items.map(toCustomerListDto),
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
  });
});

/**
 * POST /api/v1/customers {name, email, phone, document (CPF), maritalStatus?,
 * profession?, birthDate?, rg?, emergencyContacts?[], addressLine?, addressNumber?,
 * neighborhood?, complement?, city?, state?, zip?, leadId?} → 201 +
 * `{ customer, asaas: {synced} | {synced:false, error} }`. Same validation as the
 * gestão (422 with `fields`); CPF/e-mail taken → 409 `fields.document|email`.
 * `leadId` = lead conversion: links the lead to the new customer (like the
 * gestão's "Criar cadastro do cliente"). Then pushes to Asaas, best-effort.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const leadId = typeof body.leadId === "string" ? body.leadId.trim() : "";
  if (leadId) await container.crm.getLead(leadId); // 404 before creating anything
  const customer = await container.customers.create(readCustomerBody(body));
  if (leadId) await container.crm.linkLeadToCustomer(leadId, customer.id, staff.id);

  const asaas = await syncCustomerToAsaas(customer.id);
  const fresh = await container.customers.getById(customer.id);
  return NextResponse.json(
    { customer: toCustomerDetailDto(fresh), asaas },
    { status: 201 },
  );
});
