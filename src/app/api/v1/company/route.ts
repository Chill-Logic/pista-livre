import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { toDocumentDto, withSignatures } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/company → the operating company's registration data + its
 * documents + integrations. Integrations carry ONLY provider/label/state —
 * never the stored config (it holds the providers' secrets).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const c = await container.company.getCurrent();
  const [documents, integrations] = await Promise.all([
    container.documents.listByOwner("COMPANY", c.id),
    container.integrations.listForCurrentCompany(),
  ]);

  return NextResponse.json(await withSignatures({
    id: c.id,
    slug: c.slug,
    document: c.document,
    legalName: c.legalName,
    tradeName: c.tradeName,
    representative: c.representative,
    email: c.email,
    phone: c.phone,
    whatsapp: c.whatsapp,
    address: {
      line: c.addressLine,
      number: c.addressNumber,
      complement: c.complement,
      neighborhood: c.neighborhood,
      city: c.city,
      state: c.state,
      zip: c.zip,
    },
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    documents: documents.map(toDocumentDto),
    integrations: integrations.map((i) => ({
      provider: i.provider,
      label: i.label,
      configured: i.configured,
      active: i.active,
    })),
  }));
});
