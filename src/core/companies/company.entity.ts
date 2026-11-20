/**
 * The operating company (locadora). Single-tenant today, but everything is
 * modeled around Company so the system can become multi-tenant (ERP) later
 * without a retrofit. It also holds the data used to fill contracts (gradually
 * replacing the hardcode in src/infra/config/company.ts).
 */
export interface Company {
  id: string;
  slug: string;
  document: string; // CNPJ
  legalName: string; // razão social
  tradeName: string; // nome fantasia
  representative: string | null;
  email: string | null;
  phone: string | null;
  /** WhatsApp comercial, só dígitos com DDI (ex.: 5521999998888). */
  whatsapp: string | null;
  /** Chave PIX da empresa, como digitada (CNPJ, e-mail, telefone ou aleatória). */
  pixKey: string | null;
  addressLine: string | null;
  addressNumber: string | null;
  neighborhood: string | null;
  complement: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Editable company fields (slug is stable — it backs the future URL). */
export interface UpdateCompanyInput {
  document: string;
  legalName: string;
  tradeName: string;
  representative: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  pixKey: string | null;
  addressLine: string | null;
  addressNumber: string | null;
  neighborhood: string | null;
  complement: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}
