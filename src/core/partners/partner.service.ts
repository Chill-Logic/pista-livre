import type { PasswordHasher } from "../ports/password-hasher.port";
import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import {
  partnerContractSchema,
  partnerPasswordSchema,
  partnerProfileSchema,
  partnerSchema,
  partnerVehicleSchema,
  partnerVehicleUpdateSchema,
  type PartnerContractInput,
  type PartnerInput,
  type PartnerVehicleInput,
  type PartnerVehicleUpdateInput, calculatorScenarioSchema } from "./partner.dto";
import type { Partner, PartnerContract, PartnerContractVehicle } from "./partner.entity";
import type { PartnerRepository } from "./partner.repository";
import type { PartnerWindow } from "./partner-visibility";
import { sameTerms, termsSnapshot } from "./partner-terms";

/**
 * A vehicle fits a partner's contract only if it is THAT partner's: owned by
 * them, with the title in the company's name (investment) or — management —
 * in theirs OR in the company's (allowed since 22/11/2026, owner's decision).
 * Null when it fits; otherwise what to fix on the vehicle.
 */
export function ownershipMismatch(
  contract: { type: PartnerContract["type"]; partnerId: string },
  ownerPartnerId: string | null,
  titleHolderPartnerId: string | null,
): string | null {
  if (ownerPartnerId !== contract.partnerId) {
    return "Na ficha do veículo, o proprietário precisa ser este parceiro.";
  }
  if (contract.type === "INVESTMENT" && titleHolderPartnerId !== null) {
    return "No investimento, o documento fica no nome da empresa: ajuste o titular na ficha do veículo.";
  }
  if (contract.type === "MANAGEMENT" && titleHolderPartnerId !== null && titleHolderPartnerId !== contract.partnerId) {
    return "Na administração, o documento fica no nome do parceiro ou da empresa: ajuste o titular na ficha do veículo.";
  }
  return null;
}

/** Human-friendly contract code, e.g. PAR-K3F8QX2A. */
function genContractCode(): string {
  const stamp = Date.now().toString(36).toUpperCase().slice(-4);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `PAR-${stamp}${rand}`;
}

/**
 * Partners (investors and owners) and their contracts: registered by the
 * staff only, never by the partner. A motorcycle sits in at most one open
 * contract; what the partner sees is bounded by `windows` (partner-visibility).
 * Nothing here moves money.
 */
export class PartnerService {
  constructor(
    private readonly repo: PartnerRepository,
    private readonly vehicles: VehicleRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  list(): Promise<Partner[]> {
    return this.repo.list();
  }

  async getById(id: string): Promise<Partner> {
    const partner = await this.repo.findById(id);
    if (!partner) throw new NotFoundError("Partner", id);
    return partner;
  }

  async create(input: PartnerInput): Promise<Partner> {
    const data = partnerSchema.parse(input);
    await this.assertUnique(data.document, data.email);
    return this.repo.create(data);
  }

  async update(id: string, input: PartnerInput): Promise<Partner> {
    await this.getById(id);
    const data = partnerSchema.parse(input);
    await this.assertUnique(data.document, data.email, id);
    return this.repo.update(id, data);
  }

  /** Only a partner without contracts: a contract is history the partner still reads. */
  async delete(id: string): Promise<void> {
    await this.getById(id);
    if ((await this.repo.listContracts(id)).length > 0) {
      throw new ValidationError("Este parceiro tem contratos: exclua os rascunhos ou desative o parceiro.");
    }
    await this.repo.delete(id);
  }

  /** The staff sets (or resets) the partner's access; old sessions stop working. */
  async setPassword(id: string, input: { password: string }): Promise<void> {
    await this.getById(id);
    const { password } = partnerPasswordSchema.parse(input);
    await this.repo.setPassword(id, await this.hasher.hash(password));
  }

  /** Removes the access (no password = can't log in); old sessions stop working. */
  async revokeAccess(id: string): Promise<void> {
    await this.getById(id);
    await this.repo.setPassword(id, null);
  }

  /** app.parceiro login: active partner with access, right password. */
  async login(email: string, password: string): Promise<Partner | null> {
    const found = await this.repo.findByEmail(email.trim().toLowerCase());
    if (!found?.passwordHash || !found.active) return null;
    if (!(await this.hasher.compare(password, found.passwordHash))) return null;
    await this.repo.touchLogin(found.id);
    const { passwordHash: _hash, ...partner } = found;
    return partner;
  }

  async changePassword(id: string, input: { currentPassword: string; newPassword: string }): Promise<void> {
    const hash = await this.repo.passwordHashOf(id);
    if (!hash || !(await this.hasher.compare(input.currentPassword ?? "", hash))) {
      throw new ValidationError("Senha atual incorreta", { currentPassword: "Senha atual incorreta" });
    }
    const { password } = partnerPasswordSchema.parse({ password: input.newPassword });
    await this.repo.setPassword(id, await this.hasher.hash(password));
  }

  /** What the partner may change in app.parceiro: phone and pix key (only the fields sent). */
  async updateProfile(id: string, input: unknown): Promise<Partner> {
    const current = await this.getById(id);
    const sent = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
    const data = partnerProfileSchema.parse(sent);
    return this.repo.updateProfile(id, {
      phone: "phone" in sent ? data.phone : current.phone,
      pixKey: "pixKey" in sent ? data.pixKey : current.pixKey,
    });
  }

  touchLastSeen(id: string): Promise<void> {
    return this.repo.touchLastSeen(id);
  }

  // --- Contracts ---

  /** The contract's other documents (e.g. the contribution term). */
  listInstruments(contractId: string) {
    return this.repo.listInstruments(contractId);
  }

  listContracts(partnerId?: string): Promise<PartnerContract[]> {
    return this.repo.listContracts(partnerId);
  }

  async getContract(id: string): Promise<PartnerContract> {
    const contract = await this.repo.findContract(id);
    if (!contract) throw new NotFoundError("PartnerContract", id);
    return contract;
  }

  async createContract(partnerId: string, input: PartnerContractInput): Promise<PartnerContract> {
    await this.getById(partnerId);
    const data = partnerContractSchema.parse(input);
    if (data.status !== "DRAFT") {
      throw new ValidationError("O contrato nasce como rascunho: inclua os veículos e depois ative.");
    }
    return this.repo.createContract(partnerId, genContractCode(), data);
  }

  /** Saves the calculator's scenario (a working note: any situation, never a term). */
  async setCalculatorScenario(id: string, input: unknown): Promise<PartnerContract> {
    await this.getContract(id);
    const scenario = input === null ? null : calculatorScenarioSchema.parse(input);
    await this.repo.setCalculatorScenario(id, scenario);
    return this.getContract(id);
  }

  async updateContract(id: string, input: PartnerContractInput): Promise<PartnerContract> {
    const current = await this.getContract(id);
    // No `status` sent = keep the current one (a terms edit never reverts an active contract).
    const sent = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
    const data = partnerContractSchema.parse({ ...sent, status: sent.status ?? current.status });
    const next: PartnerContract = { ...current, ...data };
    const termsChanged = !sameTerms(termsSnapshot(current), termsSnapshot(next));
    if (current.status === "ACTIVE") {
      // Ending fills in the end date; nothing else of the deal changes on an active contract.
      const sameDeal = sameTerms(termsSnapshot({ ...next, endDate: current.endDate }), termsSnapshot(current));
      if (!sameDeal || data.status === "DRAFT") {
        throw new ValidationError(
          "Contrato ativo não muda os termos: para outro acordo, encerre este e crie um novo contrato.",
        );
      }
    }
    if (current.status === "DRAFT" && data.status === "ACTIVE") {
      const accepted = current.acceptedVersionId ? await this.repo.findVersion(current.acceptedVersionId) : null;
      if (!accepted || accepted.status !== "ACCEPTED" || !sameTerms(termsSnapshot(next), accepted.terms)) {
        throw new ValidationError(
          "Para ativar, o parceiro precisa aceitar a proposta com estes termos (envie a proposta pela área do parceiro).",
          { status: "Falta o aceite do parceiro" },
        );
      }
    }
    if (data.status !== "DRAFT" && current.vehicles.length === 0) {
      throw new ValidationError("Inclua ao menos um veículo antes de ativar o contrato.", { status: "Inclua ao menos um veículo" });
    }
    if (data.status === "ENDED" && !data.endDate) {
      throw new ValidationError("Informe o fim do contrato.", { endDate: "Informe o fim" });
    }
    const early = current.vehicles.find((v) => v.joinedAt < data.startDate);
    if (early) {
      throw new ValidationError("Há veículo que entrou antes do início do contrato.", { startDate: "Há veículo que entrou antes" });
    }
    const updated = await this.repo.updateContract(id, data);
    // A pending proposal no longer says what the contract says.
    if (current.status === "DRAFT" && termsChanged) await this.repo.withdrawPending(id);
    return updated;
  }

  /** Only a draft: once active, the contract is the partner's history. */
  async deleteContract(id: string): Promise<void> {
    const contract = await this.getContract(id);
    if (contract.status !== "DRAFT") {
      throw new ValidationError("Só um rascunho pode ser excluído; encerre o contrato.");
    }
    await this.repo.deleteContract(id);
  }

  async addVehicle(contractId: string, input: PartnerVehicleInput): Promise<PartnerContractVehicle> {
    const contract = await this.getContract(contractId);
    if (contract.status !== "DRAFT") {
      throw new ValidationError("Só o rascunho recebe veículos: um veículo novo entra por um contrato novo.");
    }
    const data = partnerVehicleSchema.parse(input);
    const vehicle = await this.vehicles.findById(data.vehicleId);
    if (!vehicle) {
      throw new ValidationError("Veículo não encontrado.", { vehicleId: "Veículo não encontrado" });
    }
    const mismatch = ownershipMismatch(contract, vehicle.owner?.partnerId ?? null, vehicle.titleHolder?.partnerId ?? null);
    if (mismatch) throw new ValidationError(mismatch, { vehicleId: mismatch });
    if (data.joinedAt < contract.startDate) {
      throw new ValidationError("O veículo não pode entrar antes do início do contrato.", {
        joinedAt: "Antes do início do contrato",
      });
    }
    if ((await this.repo.openLinksOfVehicle(data.vehicleId)).length > 0) {
      throw new ConflictError("Este veículo já está em outro contrato de parceiro.", {
        vehicleId: "Já está em outro contrato",
      });
    }
    const link = await this.repo.addVehicle(contractId, {
      vehicleId: data.vehicleId,
      acquisitionValue: data.acquisitionValue ?? null,
      offerWeekly: data.offerWeekly,
      offerMonthly: data.offerMonthly,
      offerRate: data.offerRate,
      offerRatePeriod: data.offerRatePeriod,
      joinedAt: data.joinedAt,
    });
    await this.repo.withdrawPending(contractId);
    return link;
  }

  /** Corrects the dates or the value; `leftAt` takes the motorcycle out (history stays). */
  async updateVehicle(contractId: string, linkId: string, input: PartnerVehicleUpdateInput): Promise<PartnerContractVehicle> {
    const contract = await this.getContract(contractId);
    const link = await this.linkOf(contractId, linkId);
    const data = partnerVehicleUpdateSchema.parse(input);
    if (data.joinedAt < contract.startDate) {
      throw new ValidationError("O veículo não pode entrar antes do início do contrato.", {
        joinedAt: "Antes do início do contrato",
      });
    }
    if (data.leftAt && data.leftAt < data.joinedAt) {
      throw new ValidationError("A saída vem antes da entrada.", { leftAt: "Antes da entrada" });
    }
    if (contract.status !== "DRAFT") {
      const same =
        data.joinedAt === link.joinedAt &&
        (data.acquisitionValue ?? null) === link.acquisitionValue &&
        data.offerWeekly === link.offerWeekly &&
        data.offerMonthly === link.offerMonthly;
      if (!same) {
        throw new ValidationError("Contrato ativo: do veículo, só se registra a saída.");
      }
    }
    if (link.leftAt && !data.leftAt) {
      const open = await this.repo.openLinksOfVehicle(link.vehicleId);
      if (open.some((o) => o.id !== link.id)) {
        throw new ConflictError("O veículo já está em outro contrato.", { leftAt: "Já está em outro contrato" });
      }
    }
    if (contract.status === "DRAFT") await this.repo.withdrawPending(contractId);
    return this.repo.updateVehicle(linkId, {
      acquisitionValue: data.acquisitionValue ?? null,
      offerWeekly: data.offerWeekly,
      offerMonthly: data.offerMonthly,
      offerRate: data.offerRate,
      offerRatePeriod: data.offerRatePeriod,
      joinedAt: data.joinedAt,
      leftAt: data.leftAt ?? null,
    });
  }

  /** Only on a draft (a mistake); on an active contract the motorcycle leaves with `leftAt`. */
  async removeVehicle(contractId: string, linkId: string): Promise<void> {
    const contract = await this.getContract(contractId);
    await this.linkOf(contractId, linkId);
    if (contract.status !== "DRAFT") {
      throw new ValidationError("Em contrato ativo, registre a saída do veículo em vez de removê-lo.");
    }
    await this.repo.removeVehicle(linkId);
    await this.repo.withdrawPending(contractId);
  }

  /** The non-ended contract a vehicle is in right now (no exit day), if any. */
  async openContractOfVehicle(vehicleId: string): Promise<PartnerContract | null> {
    const [link] = await this.repo.openLinksOfVehicle(vehicleId);
    return link ? this.repo.findContract(link.contractId) : null;
  }

  /**
   * The partner's windows: each motorcycle of their active or ended contracts,
   * from the day it joined to the day it left (or the contract ended, or
   * today). Drafts don't count — the partner sees nothing of them yet.
   */
  async windows(partnerId: string): Promise<PartnerWindow[]> {
    const contracts = (await this.repo.listContracts(partnerId)).filter((c) => c.status !== "DRAFT");
    return contracts.flatMap((c) =>
      c.vehicles.map((v) => ({
        vehicleId: v.vehicleId,
        from: v.joinedAt,
        to: v.leftAt ?? (c.status === "ENDED" ? c.endDate : null),
      })),
    );
  }

  private async linkOf(contractId: string, linkId: string): Promise<PartnerContractVehicle> {
    const link = await this.repo.findLink(linkId);
    if (!link || link.contractId !== contractId) throw new NotFoundError("PartnerContractVehicle", linkId);
    return link;
  }

  private async assertUnique(document: string, email: string, exceptId?: string): Promise<void> {
    const byDocument = await this.repo.findByDocument(document);
    if (byDocument && byDocument.id !== exceptId) {
      throw new ConflictError("Já existe um parceiro com este documento.", { document: "Documento já cadastrado" });
    }
    const byEmail = await this.repo.findByEmail(email);
    if (byEmail && byEmail.id !== exceptId) {
      throw new ConflictError("Já existe um parceiro com este e-mail.", { email: "E-mail já cadastrado" });
    }
  }
}
