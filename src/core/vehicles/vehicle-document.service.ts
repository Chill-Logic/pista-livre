import type { AiCallTrace } from "../ai-usage/ai-usage.entity";
import type { CatalogRepository } from "../catalog/catalog.repository";
import type { CompanyRepository } from "../companies/company.repository";
import type { PartnerRepository } from "../partners/partner.repository";
import type {
  VehicleDocumentFile,
  VehicleDocumentReader,
} from "../ports/vehicle-document-reader.port";
import { normalizeCnpj } from "../shared/cnpj";
import { onlyDigits } from "../shared/cpf";
import { ValidationError } from "../shared/errors";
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
 * (plate format, RENAVAM and VIN check digits), matches the catalogue and
 * finds who the title holder is. Nothing is saved: the form is prefilled and
 * the operator reviews before saving.
 */
export class VehicleDocumentService {
  constructor(
    private readonly reader: VehicleDocumentReader,
    private readonly catalog: CatalogRepository,
    private readonly companies: CompanyRepository,
    private readonly partners: PartnerRepository,
  ) {}

  isEnabled(): Promise<boolean> {
    return this.reader.isEnabled();
  }

  async read(file: VehicleDocumentFile, trace: AiCallTrace): Promise<VehicleDocumentResult> {
    const items = (await this.catalog.list()).filter((item) => item.active);
    const reading = await this.reader.read(
      file,
      items.map((item) => ({ id: item.id, label: `${item.brandName} ${item.modelName} ${item.year}` })),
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

    return {
      fields: {
        plate,
        renavam,
        chassis,
        color: reading.color.trim() ? titleCase(reading.color) : "",
        catalogItemId: item?.id ?? null,
        brand: item?.brandName ?? "",
        model: item?.modelName ?? "",
        year: item?.year ?? modelYear,
      },
      document: {
        brandModel: reading.brandModel.trim(),
        manufactureYear: documentYear(reading.manufactureYear),
        modelYear,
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
