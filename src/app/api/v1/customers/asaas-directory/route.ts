import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/customers/asaas-directory → {asaasOnly[{id (cus_…), name,
 * document, email, phone}], reconcilable[{customerId, customerName, document,
 * asaasCustomerId}], inBothDocuments[], error}. Read-through of the Asaas
 * customers (first 100), by CPF: `asaasOnly` = not here (import them);
 * `reconcilable` = same CPF on both sides but NOT linked (link with one click);
 * `inBothDocuments` = CPFs (digits) present on both sides — the list's "Em
 * ambos". Asaas down → empty lists + `error`.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  try {
    const { asaasCustomers, asaasOnly, reconcilable } = await container.billing.getAsaasDirectory();
    const only = new Set(asaasOnly.map((c) => c.id));
    return NextResponse.json({
      asaasOnly,
      reconcilable,
      inBothDocuments: asaasCustomers
        .filter((c) => !only.has(c.id))
        .map((c) => c.document.replace(/\D/g, "")),
      error: null,
    });
  } catch (e) {
    return NextResponse.json({
      asaasOnly: [],
      reconcilable: [],
      inBothDocuments: [],
      error: (e as Error).message || "Asaas indisponível",
    });
  }
});
