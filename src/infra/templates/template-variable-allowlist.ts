import type { VariableModel } from "@/core/ports/variable-schema.port";

/**
 * Columns that may become document (contract/proposal) variables, per model.
 *
 * This is an ALLOWLIST on purpose: it used to be a denylist, so every new column
 * (a hash, a token counter, a PWA timestamp…) leaked into the template editor
 * and into the merged variables by default. Now a new column stays out until
 * someone decides it is document content and adds it here.
 *
 * The list below is exactly what the old denylist exposed, minus pure plumbing
 * (`tokenVersion`, `pwa*`, billing automation state…), so templates already
 * saved keep resolving. Curated variables (`customer.cpf`, `vehicle.brandModel`,
 * `rental.weeklyRate`…) live in the catalogs and do not depend on this list.
 *
 * Kept pure (no Prisma import) so the test can check it without a database.
 */
export const TEMPLATE_VARIABLE_ALLOWLIST: Record<VariableModel, readonly string[]> = {
  Customer: [
    "name",
    "email",
    "phone",
    "status",
    "document",
    "nationality",
    "maritalStatus",
    "profession",
    "birthDate",
    "rg",
    // Legacy mirror of the 1st emergency contact (the list lives in the Json
    // `emergencyContacts`). Kept only because saved templates may print it.
    "emergencyContactName",
    "emergencyContactRelation",
    "emergencyContactPhone",
    "emergencyContactEmail",
    "driverLicense",
    "driverLicenseIssuedAt",
    "driverLicenseValidUntil",
    "addressLine",
    "addressNumber",
    "neighborhood",
    "complement",
    "city",
    "state",
    "zip",
  ],
  // `rate`/`ratePeriod`/`mileage` still exist on the table but are dead (price
  // lives on the Rental, km comes from inspections) — offering them would mislead.
  Vehicle: ["plate", "year", "color", "chassis", "renavam", "status"],
  Rental: [
    "code",
    "startDate",
    "endDate",
    "handoverAt",
    "terminatedAt",
    "terminationOtherReason",
    "terminationNotes",
    "rate",
    "ratePeriod",
    "paymentMethod",
    "paymentWeekday",
    "rentBillingTiming",
    // Published as `caution.*` by the contract catalog (`suppressRaw`).
    "cautionType",
    "cautionTotal",
    "cautionInstallmentValue",
    "cautionWeekday",
    "status",
    "source",
    "notes",
    "maintenanceRule",
    "reimbursementAllowed",
  ],
  Company: [
    "document",
    "legalName",
    "tradeName",
    "representative",
    "email",
    "phone",
    "whatsapp",
    "pixKey",
    "addressLine",
    "addressNumber",
    "neighborhood",
    "complement",
    "city",
    "state",
    "zip",
  ],
  InspectionPolicy: ["fullEveryDays", "kmEveryDays", "kmEveryKm", "kmOnMaintenance"],
  // The attribution block (first*/last*/reopen*) is analytics, not content.
  Lead: [
    "name",
    "phone",
    "email",
    "desiredVehicle",
    "status",
    "lostReason",
    "notes",
    "appsExperience",
    "incomeType",
    "wantsOwnVehicle",
    "qualifiedAt",
  ],
};

export function isAllowedTemplateField(model: VariableModel, name: string): boolean {
  return TEMPLATE_VARIABLE_ALLOWLIST[model].includes(name);
}
