import { NextResponse } from "next/server";
import { ProviderError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toCustomerDetailDto } from "../../customer-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/customers/:id/asaas-sync → customer detail. "Vincular ao
 * Asaas": finds the person at Asaas by CPF (or creates them) and pushes the
 * full profile (NF-ready). For whoever registered through the public flow,
 * which never touches the gateway. Already linked = refreshes the profile
 * there. Asaas refusing (missing data, outage) → 502 with its message — here
 * the person asked for it, so the failure is shown, not swallowed.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.customers.getById(id); // 404
    try {
      await container.billing.pushCustomerToAsaas(id);
    } catch (error) {
      const detail = error instanceof Error && error.message ? `: ${error.message}` : ".";
      throw new ProviderError(`O Asaas não aceitou o cadastro${detail}`);
    }
    // Just linked: the notifications follow the live rental template (best-effort).
    await container.asaasNotificationTemplates.applyToCustomer(id).catch(() => undefined);
    return NextResponse.json(toCustomerDetailDto(await container.customers.getById(id)));
  },
);
