import { Prisma, type PrismaClient } from "@prisma/client";
import type { PartnerContractData, PartnerData } from "@/core/partners/partner.dto";
import type {
  Partner,
  PartnerContract,
  PartnerContractVehicle,
  PartnerContractInstrument,
  PartnerContractVersion,
  PartnerInstrumentKind,
  PartnerProposalStatus,
  PartnerVersionAttachment,
} from "@/core/partners/partner.entity";
import type { PartnerRepository, VehicleLinkData } from "@/core/partners/partner.repository";
import { fieldCipher } from "@/infra/crypto/field-cipher";

type PartnerRow = Prisma.PartnerGetPayload<Record<string, never>>;
type LinkRow = Prisma.PartnerContractVehicleGetPayload<Record<string, never>>;
type ContractRow = Prisma.PartnerContractGetPayload<{ include: { vehicles: true } }>;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const calendar = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const num = (d: Prisma.Decimal | null) => (d == null ? null : d.toNumber());
const indexOf = (document: string) => fieldCipher.blindIndex(document);

function toPartner(row: PartnerRow): Partner {
  return {
    id: row.id,
    name: row.name,
    tradeName: row.tradeName,
    documentType: row.documentType,
    document: fieldCipher.decrypt(row.document) ?? "",
    email: row.email,
    phone: row.phone,
    pixKey: row.pixKey,
    notes: row.notes,
    active: row.active,
    hasAccess: row.passwordHash !== null,
    lastLoginAt: row.lastLoginAt,
    lastSeenAt: row.lastSeenAt,
    createdAt: row.createdAt,
  };
}

function toLink(row: LinkRow): PartnerContractVehicle {
  return {
    id: row.id,
    contractId: row.contractId,
    vehicleId: row.vehicleId,
    acquisitionValue: num(row.acquisitionValue),
    offerWeekly: num(row.offerWeekly),
    offerMonthly: num(row.offerMonthly),
    offerRate: num(row.offerRate),
    offerRatePeriod: row.offerRatePeriod,
    joinedAt: day(row.joinedAt) as string,
    leftAt: day(row.leftAt),
  };
}

function toContract(row: ContractRow): PartnerContract {
  return {
    id: row.id,
    code: row.code,
    partnerId: row.partnerId,
    type: row.type,
    status: row.status,
    contributionType: row.contributionType,
    contributionAmount: num(row.contributionAmount),
    contributionDate: day(row.contributionDate),
    shareBase: row.shareBase,
    sharePercent: num(row.sharePercent),
    adminFeePercent: num(row.adminFeePercent),
    adminFeeFixed: num(row.adminFeeFixed),
    payoutMode: row.payoutMode === "FIXED" ? "FIXED" : "SHARE",
    fixedPayout: num(row.fixedPayout),
    maintenanceFeePercent: num(row.maintenanceFeePercent),
    maintenanceMode: (row.maintenanceMode as PartnerContract["maintenanceMode"]) ?? null,
    payoutFrequency: row.payoutFrequency,
    payoutDay: row.payoutDay,
    payoutWeekday: row.payoutWeekday,
    costs: {
      maintenance: row.maintenancePaidBy,
      insurance: row.insurancePaidBy,
      tracker: row.trackerPaidBy,
      taxes: row.taxesPaidBy,
      fines: row.finesPaidBy,
    },
    startDate: day(row.startDate) as string,
    endDate: day(row.endDate),
    notes: row.notes,
    documentId: row.documentId,
    documentGeneratedAt: row.documentGeneratedAt,
    calculatorScenario:
      row.calculatorScenario && typeof row.calculatorScenario === "object"
        ? (row.calculatorScenario as unknown as PartnerContract["calculatorScenario"])
        : null,
    acceptedVersionId: row.acceptedVersionId,
    vehicles: row.vehicles.map(toLink).sort((a, b) => a.joinedAt.localeCompare(b.joinedAt)),
    createdAt: row.createdAt,
  };
}

type VersionRow = Prisma.PartnerContractVersionGetPayload<Record<string, never>>;

function toVersion(row: VersionRow): PartnerContractVersion {
  return {
    id: row.id,
    contractId: row.contractId,
    number: row.number,
    status: row.status,
    terms: row.terms,
    bodyHtml: row.bodyHtml,
    documentId: row.documentId,
    proposedByUserId: row.proposedByUserId,
    decidedAt: row.decidedAt,
    decisionNote: row.decisionNote,
    decidedIp: row.decidedIp,
    decidedUserAgent: row.decidedUserAgent,
    signatureRequestId: row.signatureRequestId,
    attachments: Array.isArray(row.attachments) ? (row.attachments as unknown as PartnerVersionAttachment[]) : [],
    createdAt: row.createdAt,
  };
}

type InstrumentRow = Prisma.PartnerContractInstrumentGetPayload<Record<string, never>>;

function toInstrument(row: InstrumentRow): PartnerContractInstrument {
  return {
    id: row.id,
    contractId: row.contractId,
    kind: row.kind as PartnerInstrumentKind,
    documentId: row.documentId,
    documentGeneratedAt: row.documentGeneratedAt,
    createdAt: row.createdAt,
  };
}

function partnerData(data: PartnerData) {
  return {
    name: data.name,
    tradeName: data.tradeName,
    documentType: data.documentType,
    document: fieldCipher.encrypt(data.document) as string,
    documentHash: indexOf(data.document),
    email: data.email,
    phone: data.phone,
    pixKey: data.pixKey,
    notes: data.notes,
    active: data.active,
  };
}

function contractData(data: PartnerContractData) {
  return {
    type: data.type,
    status: data.status,
    contributionType: data.contributionType,
    contributionAmount: data.contributionAmount,
    contributionDate: data.contributionDate ? calendar(data.contributionDate) : null,
    shareBase: data.shareBase,
    sharePercent: data.sharePercent,
    adminFeePercent: data.adminFeePercent,
    adminFeeFixed: data.adminFeeFixed,
    payoutMode: data.payoutMode,
    fixedPayout: data.fixedPayout,
    maintenanceFeePercent: data.maintenanceFeePercent,
    maintenanceMode: data.maintenanceMode,
    payoutFrequency: data.payoutFrequency,
    payoutDay: data.payoutDay,
    payoutWeekday: data.payoutWeekday,
    maintenancePaidBy: data.costs.maintenance,
    insurancePaidBy: data.costs.insurance,
    trackerPaidBy: data.costs.tracker,
    taxesPaidBy: data.costs.taxes,
    finesPaidBy: data.costs.fines,
    startDate: calendar(data.startDate),
    endDate: data.endDate ? calendar(data.endDate) : null,
    notes: data.notes,
  };
}

/** The document is ciphered (`fieldCipher`), unique through its blind index. */
export class PrismaPartnerRepository implements PartnerRepository {
  constructor(private readonly db: PrismaClient) {}

  async list(): Promise<Partner[]> {
    const rows = await this.db.partner.findMany({ orderBy: { name: "asc" } });
    return rows.map(toPartner);
  }

  async findById(id: string): Promise<Partner | null> {
    const row = await this.db.partner.findUnique({ where: { id } });
    return row ? toPartner(row) : null;
  }

  async findByDocument(document: string): Promise<Partner | null> {
    const row = await this.db.partner.findUnique({ where: { documentHash: indexOf(document) } });
    return row ? toPartner(row) : null;
  }

  async findByEmail(email: string) {
    const row = await this.db.partner.findUnique({ where: { email: email.toLowerCase() } });
    return row ? { ...toPartner(row), passwordHash: row.passwordHash } : null;
  }

  async create(data: PartnerData): Promise<Partner> {
    return toPartner(await this.db.partner.create({ data: partnerData(data) }));
  }

  async update(id: string, data: PartnerData): Promise<Partner> {
    return toPartner(await this.db.partner.update({ where: { id }, data: partnerData(data) }));
  }

  async updateProfile(id: string, data: { phone: string | null; pixKey: string | null }): Promise<Partner> {
    return toPartner(await this.db.partner.update({ where: { id }, data }));
  }

  async delete(id: string): Promise<void> {
    await this.db.partner.delete({ where: { id } });
  }

  async setPassword(id: string, passwordHash: string | null): Promise<void> {
    await this.db.partner.update({ where: { id }, data: { passwordHash, tokenVersion: { increment: 1 } } });
  }

  async passwordHashOf(id: string): Promise<string | null> {
    const row = await this.db.partner.findUnique({ where: { id }, select: { passwordHash: true } });
    return row?.passwordHash ?? null;
  }

  async touchLogin(id: string): Promise<void> {
    await this.db.partner.update({ where: { id }, data: { lastLoginAt: new Date(), lastSeenAt: new Date() } });
  }

  async touchLastSeen(id: string): Promise<void> {
    await this.db.partner.update({ where: { id }, data: { lastSeenAt: new Date() } });
  }

  async listContracts(partnerId?: string): Promise<PartnerContract[]> {
    const rows = await this.db.partnerContract.findMany({
      where: partnerId ? { partnerId } : {},
      include: { vehicles: true },
      orderBy: { startDate: "desc" },
    });
    return rows.map(toContract);
  }

  async findContract(id: string): Promise<PartnerContract | null> {
    const row = await this.db.partnerContract.findUnique({ where: { id }, include: { vehicles: true } });
    return row ? toContract(row) : null;
  }

  async createContract(partnerId: string, code: string, data: PartnerContractData): Promise<PartnerContract> {
    const row = await this.db.partnerContract.create({
      data: { ...contractData(data), partnerId, code },
      include: { vehicles: true },
    });
    return toContract(row);
  }

  async updateContract(id: string, data: PartnerContractData): Promise<PartnerContract> {
    const row = await this.db.partnerContract.update({
      where: { id },
      data: contractData(data),
      include: { vehicles: true },
    });
    return toContract(row);
  }

  async deleteContract(id: string): Promise<void> {
    await this.db.partnerContract.delete({ where: { id } });
  }

  async setAcceptedVersion(contractId: string, versionId: string | null): Promise<void> {
    await this.db.partnerContract.update({ where: { id: contractId }, data: { acceptedVersionId: versionId } });
  }

  async listVersions(contractId: string): Promise<PartnerContractVersion[]> {
    const rows = await this.db.partnerContractVersion.findMany({ where: { contractId }, orderBy: { number: "desc" } });
    return rows.map(toVersion);
  }

  async findVersion(id: string): Promise<PartnerContractVersion | null> {
    const row = await this.db.partnerContractVersion.findUnique({ where: { id } });
    return row ? toVersion(row) : null;
  }

  async createVersion(data: {
    contractId: string;
    terms: unknown;
    bodyHtml: string;
    documentId: string;
    proposedByUserId: string | null;
    attachments?: PartnerVersionAttachment[];
  }): Promise<PartnerContractVersion> {
    // Numbered per contract inside one transaction (no gap, no duplicate).
    const row = await this.db.$transaction(async (tx) => {
      const last = await tx.partnerContractVersion.findFirst({
        where: { contractId: data.contractId },
        orderBy: { number: "desc" },
        select: { number: true },
      });
      return tx.partnerContractVersion.create({
        data: {
          ...data,
          terms: data.terms as Prisma.InputJsonValue,
          attachments: (data.attachments ?? []) as unknown as Prisma.InputJsonValue,
          number: (last?.number ?? 0) + 1,
        },
      });
    });
    return toVersion(row);
  }

  async decideVersion(
    id: string,
    from: PartnerProposalStatus,
    data: { status: PartnerProposalStatus; decisionNote?: string | null; decidedIp?: string | null; decidedUserAgent?: string | null },
  ): Promise<boolean> {
    const done = await this.db.partnerContractVersion.updateMany({
      where: { id, status: from },
      data: { ...data, decidedAt: new Date() },
    });
    return done.count === 1;
  }

  async withdrawPending(contractId: string): Promise<number> {
    const done = await this.db.partnerContractVersion.updateMany({
      where: { contractId, status: "PROPOSED" },
      data: { status: "WITHDRAWN", decidedAt: new Date() },
    });
    return done.count;
  }

  async supersedeAccepted(contractId: string, exceptId: string): Promise<void> {
    await this.db.partnerContractVersion.updateMany({
      where: { contractId, status: "ACCEPTED", id: { not: exceptId } },
      data: { status: "SUPERSEDED" },
    });
  }

  async listInstruments(contractId: string): Promise<PartnerContractInstrument[]> {
    const rows = await this.db.partnerContractInstrument.findMany({ where: { contractId }, orderBy: { createdAt: "asc" } });
    return rows.map(toInstrument);
  }

  async findInstrument(id: string): Promise<PartnerContractInstrument | null> {
    const row = await this.db.partnerContractInstrument.findUnique({ where: { id } });
    return row ? toInstrument(row) : null;
  }

  async addInstrument(contractId: string, kind: PartnerInstrumentKind): Promise<PartnerContractInstrument> {
    const row = await this.db.partnerContractInstrument.upsert({
      where: { contractId_kind: { contractId, kind } },
      create: { contractId, kind },
      update: {},
    });
    return toInstrument(row);
  }

  async removeInstrument(id: string): Promise<void> {
    await this.db.partnerContractInstrument.delete({ where: { id } });
  }

  async setInstrumentDocument(id: string, documentId: string): Promise<void> {
    await this.db.partnerContractInstrument.update({
      where: { id },
      data: { documentId, documentGeneratedAt: new Date() },
    });
  }

  async setVersionSignature(id: string, signatureRequestId: string): Promise<void> {
    await this.db.partnerContractVersion.update({ where: { id }, data: { signatureRequestId } });
  }

  async setCalculatorScenario(id: string, scenario: PartnerContract["calculatorScenario"]): Promise<void> {
    await this.db.partnerContract.update({
      where: { id },
      data: { calculatorScenario: scenario ? (scenario as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
    });
  }

  async setContractDocument(id: string, documentId: string): Promise<void> {
    await this.db.partnerContract.update({ where: { id }, data: { documentId, documentGeneratedAt: new Date() } });
  }

  async openLinksOfVehicle(vehicleId: string): Promise<PartnerContractVehicle[]> {
    const rows = await this.db.partnerContractVehicle.findMany({
      where: { vehicleId, leftAt: null, contract: { status: { not: "ENDED" } } },
    });
    return rows.map(toLink);
  }

  async findLink(id: string): Promise<PartnerContractVehicle | null> {
    const row = await this.db.partnerContractVehicle.findUnique({ where: { id } });
    return row ? toLink(row) : null;
  }

  async addVehicle(
    contractId: string,
    data: VehicleLinkData & { vehicleId: string },
  ): Promise<PartnerContractVehicle> {
    const row = await this.db.partnerContractVehicle.create({
      data: {
        contractId,
        vehicleId: data.vehicleId,
        acquisitionValue: data.acquisitionValue,
        offerWeekly: data.offerWeekly,
        offerMonthly: data.offerMonthly,
        offerRate: data.offerRate,
        offerRatePeriod: data.offerRatePeriod,
        joinedAt: calendar(data.joinedAt),
      },
    });
    return toLink(row);
  }

  async updateVehicle(
    id: string,
    data: VehicleLinkData & { leftAt: string | null },
  ): Promise<PartnerContractVehicle> {
    const row = await this.db.partnerContractVehicle.update({
      where: { id },
      data: {
        acquisitionValue: data.acquisitionValue,
        offerWeekly: data.offerWeekly,
        offerMonthly: data.offerMonthly,
        offerRate: data.offerRate,
        offerRatePeriod: data.offerRatePeriod,
        joinedAt: calendar(data.joinedAt),
        leftAt: data.leftAt ? calendar(data.leftAt) : null,
      },
    });
    return toLink(row);
  }

  async removeVehicle(id: string): Promise<void> {
    await this.db.partnerContractVehicle.delete({ where: { id } });
  }
}
