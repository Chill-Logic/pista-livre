import type { Customer } from "@/core/customers/customer.entity";

/** Customer row of the SPA list (staff only). */
export function toCustomerListDto(c: Customer) {
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    document: c.document,
    status: c.status,
    isTest: c.isTest,
    /** Came from a suspect lead through the site; its files are in quarantine. */
    suspect: Boolean(c.suspectAt),
    /** Has a linked Asaas customer (billing/NF ready). */
    asaasLinked: Boolean(c.asaasCustomerId),
    lastLoginAt: c.lastLoginAt,
    /** PWA: used the installed app (first/last) and clicked "Instalar". */
    pwaFirstUsedAt: c.pwaFirstUsedAt,
    pwaLastUsedAt: c.pwaLastUsedAt,
    pwaInstalledAt: c.pwaInstalledAt,
    createdAt: c.createdAt,
  };
}

/**
 * Full record for the staff detail — the same data /gestao/clientes/[id] shows.
 * Portal password hash never leaves the repository (not on the entity).
 */
export function toCustomerDetailDto(c: Customer) {
  return {
    ...toCustomerListDto(c),
    nationality: c.nationality,
    maritalStatus: c.maritalStatus,
    profession: c.profession,
    birthDate: c.birthDate,
    rg: c.rg,
    driverLicense: c.driverLicense,
    driverLicenseIssuedAt: c.driverLicenseIssuedAt,
    driverLicenseValidUntil: c.driverLicenseValidUntil,
    address: {
      line: c.addressLine,
      number: c.addressNumber,
      neighborhood: c.neighborhood,
      complement: c.complement,
      city: c.city,
      state: c.state,
      zip: c.zip,
    },
    emergencyContacts: c.emergencyContacts,
    // Compatibilidade (webapp antigo em cache): o 1º contato, como era antes.
    emergencyContact: c.emergencyContacts[0] ?? {
      name: null,
      relation: null,
      phone: null,
      email: null,
    },
    asaasCustomerId: c.asaasCustomerId,
    excludeFromMetrics: c.excludeFromMetrics,
    updatedAt: c.updatedAt,
  };
}
