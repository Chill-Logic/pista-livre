import { container } from "@/infra/container";
import { toDocumentDto, withSignatures } from "@/app/api/v1/document-dto";

/**
 * The company as GET /company shows it — registration data + documents +
 * integrations (provider/label/state ONLY, never the stored config: it holds the
 * providers' secrets). Also the body of PUT /company.
 */
export async function companyView() {
  const c = await container.company.getCurrent();
  const [documents, integrations] = await Promise.all([
    container.documents.listByOwner("COMPANY", c.id),
    container.integrations.listForCurrentCompany(),
  ]);

  return withSignatures({
    id: c.id,
    slug: c.slug,
    document: c.document,
    legalName: c.legalName,
    tradeName: c.tradeName,
    representative: c.representative,
    email: c.email,
    phone: c.phone,
    whatsapp: c.whatsapp,
    pixKey: c.pixKey,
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
  });
}
