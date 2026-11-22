import type { PartnerContractData, PartnerData } from "./partner.dto";
import type {
  Partner,
  PartnerContract,
  PartnerContractVehicle,
  PartnerContractInstrument,
  PartnerContractVersion,
  PartnerInstrumentKind,
  PartnerProposalStatus,
  PartnerVersionAttachment,
  PartnerCalculatorScenario,
} from "./partner.entity";

export interface VehicleLinkData {
  acquisitionValue: number | null;
  offerWeekly: number | null;
  offerMonthly: number | null;
  /** Mirror of the monthly offer, else the weekly. */
  offerRate: number;
  offerRatePeriod: "WEEKLY" | "MONTHLY";
  joinedAt: string;
}

export interface PartnerRepository {
  list(): Promise<Partner[]>;
  findById(id: string): Promise<Partner | null>;
  /** By the document (blind index), to refuse a duplicate. */
  findByDocument(document: string): Promise<Partner | null>;
  findByEmail(email: string): Promise<(Partner & { passwordHash: string | null }) | null>;
  create(data: PartnerData): Promise<Partner>;
  update(id: string, data: PartnerData): Promise<Partner>;
  updateProfile(id: string, data: { phone: string | null; pixKey: string | null }): Promise<Partner>;
  delete(id: string): Promise<void>;
  /** Sets the password and bumps `tokenVersion` (old tokens stop working). */
  setPassword(id: string, passwordHash: string | null): Promise<void>;
  passwordHashOf(id: string): Promise<string | null>;
  touchLogin(id: string): Promise<void>;
  touchLastSeen(id: string): Promise<void>;

  listContracts(partnerId?: string): Promise<PartnerContract[]>;
  findContract(id: string): Promise<PartnerContract | null>;
  createContract(partnerId: string, code: string, data: PartnerContractData): Promise<PartnerContract>;
  updateContract(id: string, data: PartnerContractData): Promise<PartnerContract>;
  deleteContract(id: string): Promise<void>;
  setContractDocument(id: string, documentId: string): Promise<void>;
  setCalculatorScenario(id: string, scenario: PartnerCalculatorScenario | null): Promise<void>;
  setAcceptedVersion(contractId: string, versionId: string | null): Promise<void>;

  // Proposal versions.
  listVersions(contractId: string): Promise<PartnerContractVersion[]>;
  findVersion(id: string): Promise<PartnerContractVersion | null>;
  createVersion(data: {
    contractId: string;
    terms: unknown;
    bodyHtml: string;
    documentId: string;
    proposedByUserId: string | null;
    attachments?: PartnerVersionAttachment[];
  }): Promise<PartnerContractVersion>;
  /** Moves a version, only if it is still in `from` (atomic: a double click decides once). */
  decideVersion(
    id: string,
    from: PartnerProposalStatus,
    data: {
      status: PartnerProposalStatus;
      decisionNote?: string | null;
      decidedIp?: string | null;
      decidedUserAgent?: string | null;
    },
  ): Promise<boolean>;
  /** Pending proposals of the contract → WITHDRAWN (the terms changed under them). */
  withdrawPending(contractId: string): Promise<number>;
  /** The previous accepted version → SUPERSEDED. */
  supersedeAccepted(contractId: string, exceptId: string): Promise<void>;
  setVersionSignature(id: string, signatureRequestId: string): Promise<void>;

  // The contract's other documents (e.g. the contribution term).
  listInstruments(contractId: string): Promise<PartnerContractInstrument[]>;
  findInstrument(id: string): Promise<PartnerContractInstrument | null>;
  /** Creates it; when it already exists (one per kind), returns that one. */
  addInstrument(contractId: string, kind: PartnerInstrumentKind): Promise<PartnerContractInstrument>;
  removeInstrument(id: string): Promise<void>;
  setInstrumentDocument(id: string, documentId: string): Promise<void>;

  /** Links of a vehicle in contracts not ENDED, without a `leftAt` (at most one is allowed). */
  openLinksOfVehicle(vehicleId: string): Promise<PartnerContractVehicle[]>;
  findLink(id: string): Promise<PartnerContractVehicle | null>;
  addVehicle(
    contractId: string,
    data: VehicleLinkData & { vehicleId: string },
  ): Promise<PartnerContractVehicle>;
  updateVehicle(
    id: string,
    data: VehicleLinkData & { leftAt: string | null },
  ): Promise<PartnerContractVehicle>;
  removeVehicle(id: string): Promise<void>;
}
