import type { AiCallTrace } from "../ai-usage/ai-usage.entity";
import type { CatalogRepository } from "../catalog/catalog.repository";
import type { CategoryRepository } from "../categories/category.repository";
import type { CompanyRepository } from "../companies/company.repository";
import type { PartnerRepository } from "../partners/partner.repository";
import type {
  VehicleDocumentFile,
  VehicleDocumentReader,
} from "../ports/vehicle-document-reader.port";
import { normalizeCnpj } from "../shared/cnpj";
import { onlyDigits } from "../shared/cpf";
import { ValidationError } from "../shared/errors";
import type { VehicleTypeRepository } from "../vehicle-types/vehicle-type.repository";
import {
  chassisCheckDigitMatches,
  documentYear,
  isValidChassis,
  isValidPlate,
  isValidRenavam,
  normalizeChassis,
  normalizePlate,
  titleCase,
  type VehicleDocumentHolder,
  type VehicleDocumentResult,
  type VehicleDocumentReview,
} from "./vehicle-document";

/**
 * "Preencher pelo documento": the AI reads the CRLV, this checks what it read
 * (plate format, RENAVAM and VIN check digits), matches the catalogue, the
 * vehicle type and the category (ESPÉCIE / TIPO) and finds who the title
 * holder is. Nothing is saved: the form is prefilled and the operator reviews
 * before saving.
 */
export class VehicleDocumentService {
  constructor(
    private readonly reader: VehicleDocumentReader,
    private readonly catalog: CatalogRepository,
    private readonly types: VehicleTypeRepository,
    private readonly categories: CategoryRepository,
    private readonly companies: CompanyRepository,
    private readonly partners: PartnerRepository,
  ) {}

  isEnabled(): Promise<boolean> {
    return this.reader.isEnabled();
  }

  async read(file: VehicleDocumentFile, trace: AiCallTrace): Promise<VehicleDocumentResult> {
    const [catalog, types, categories] = await Promise.all([
      this.catalog.list(),
      this.types.listAll(),
      this.categories.listAll(),
    ]);
    const items = catalog.filter((item) => item.active);
    const reading = await this.reader.read(
      file,
      {
        catalog: items.map((item) => ({ id: item.id, label: `${item.brandName} ${item.modelName} ${item.year}` })),
        types: types.map((type) => ({ id: type.id, label: type.name })),
        categories: categories.map((c) => ({ id: c.id, label: `${c.name} (${c.type.name})` })),
      },
      trace,
    );
    if (!reading.isVehicleDocument) {
      throw new ValidationError(
        "Não consegui ler um documento de veículo (CRLV) nesse arquivo. Tente uma foto mais nítida, de frente e sem reflexo.",
      );
    }

    const review: VehicleDocumentReview[] = [];
    const plate = normalizePlate(reading.plate);
    if (!isValidPlate(plate)) review.push("plate");
    const renavam = onlyDigits(reading.renavam);
    if (!isValidRenavam(renavam)) review.push("renavam");
    const chassis = normalizeChassis(reading.chassis);
    if (!isValidChassis(chassis) || !chassisCheckDigitMatches(chassis)) review.push("chassis");

    const modelYear = documentYear(reading.modelYear);
    const item = items.find((entry) => entry.id === reading.catalogItemId) ?? null;
    if (!item) review.push("model");
    // The catalogue is model + year: a match of another year is the model's guess.
    else if (modelYear !== null && item.year !== modelYear) review.push("year");

    // A category implies its type; one of another type than the read one is dropped.
    const category = categories.find((c) => c.id === reading.categoryId) ?? null;
    const type =
      types.find((t) => t.id === reading.vehicleTypeId) ?? category?.type ?? null;
    const sameType = category && type && category.type.id === type.id ? category : null;
    if (!type) review.push("type");
    if (!sameType) review.push("category");

    return {
      fields: {
        plate,
        renavam,
        chassis,
        color: reading.color.trim() ? titleCase(reading.color) : "",
        typeSlug: type?.slug ?? "",
        categoryId: sameType?.id ?? null,
        catalogItemId: item?.id ?? null,
        brand: item?.brandName ?? "",
        model: item?.modelName ?? "",
        year: item?.year ?? modelYear,
      },
      document: {
        brandModel: reading.brandModel.trim(),
        manufactureYear: documentYear(reading.manufactureYear),
        modelYear,
        speciesType: reading.speciesType.trim(),
      },
      titleHolder: await this.holderOf(reading.holderName, reading.holderDocument),
      review,
    };
  }

  /** The company (its own CNPJ), a registered partner, or someone not registered. */
  private async holderOf(name: string, printed: string): Promise<VehicleDocumentHolder | null> {
    const document = normalizeCnpj(printed);
    if (document.length !== 11 && document.length !== 14) return null;
    const company = await this.companies.getCurrent();
    if (company && normalizeCnpj(company.document) === document) return { kind: "company" };
    // Partners store CPF as digits and CNPJ normalized: both are this string.
    const partner = await this.partners.findByDocument(document);
    if (partner) return { kind: "partner", partnerId: partner.id, name: partner.name };
    return { kind: "unknown", name: titleCase(name), document };
  }
}
