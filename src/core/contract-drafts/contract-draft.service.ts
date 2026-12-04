import type { EventBus } from "../ports/event-bus.port";
import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import { type ContractDraft, type ContractDraftVia, pushRevision } from "./contract-draft.entity";
import type { ContractDraftRepository } from "./contract-draft.repository";

/** The contract body merged from the template (ContractService.buildDraft). */
export type BuildContractBody = (rentalId: string, templateId: string) => Promise<string>;
/** Refuses a rental that can't have a contract made here (retroactive, no valid CNH). */
export type AssertContractable = (rentalId: string) => Promise<void>;
/** Strips what the contract must never carry (scripts, styles…). */
export type SanitizeHtml = (html: string) => string;
/** A partner contract's text, from the base text and its terms. */
export type BuildPartnerContractBody = (partnerContractId: string) => Promise<string>;
/** Refuses changing a partner contract's text once it left the house (not a draft, or a proposal waiting). */
export type AssertPartnerDraftEditable = (partnerContractId: string) => Promise<void>;

/** Another document of a partner contract: its base text, and the contract it belongs to (for the lock). */
export interface PartnerInstrumentDrafts {
  buildBody(instrumentId: string): Promise<string>;
  contractOf(instrumentId: string): Promise<string>;
}

/** Big enough for any contract; a wall against pasting a book. */
export const CONTRACT_DRAFT_MAX_HTML = 60_000;

/** Editor saves closer than this to the previous one (same person) are one revision. */
const EDITOR_COALESCE_MS = 5 * 60 * 1000;

/** A tool edit retries this many times when a person saved in between. */
const EDIT_ATTEMPTS = 3;

export interface ContractDraftActor {
  via: ContractDraftVia;
  userId: string | null;
}

/**
 * The contract text under review, shared by the editor, the in-app chat and
 * MCP clients. Every save carries the version it read: an older one is
 * refused with 409 (the editor reloads; a tool re-applies its edit on the
 * fresh text). Each change keeps the previous text, so it can be undone.
 * Generating the contract (ContractService.finalize) stays a human action.
 */
export class ContractDraftService {
  constructor(
    private readonly repo: ContractDraftRepository,
    private readonly events: EventBus,
    private readonly buildBody: BuildContractBody,
    private readonly assertContractable: AssertContractable,
    private readonly sanitize: SanitizeHtml,
    private readonly buildPartnerBody?: BuildPartnerContractBody,
    private readonly assertPartnerEditable?: AssertPartnerDraftEditable,
    private readonly partnerInstruments?: PartnerInstrumentDrafts,
  ) {}

  /** The text of another document of a partner contract (same rules as the contract's). */
  async openForPartnerInstrument(instrumentId: string, actor: ContractDraftActor): Promise<ContractDraft> {
    const existing = await this.repo.findByPartnerInstrument(instrumentId);
    if (existing) return existing;
    if (!this.partnerInstruments) throw new ValidationError("Rascunho do documento do parceiro indisponível.");
    const html = await this.partnerInstruments.buildBody(instrumentId);
    return this.repo.createOrGetForPartnerInstrument(instrumentId, {
      html,
      via: "template",
      userId: actor.userId,
      history: [],
    });
  }

  findForPartnerInstrument(instrumentId: string): Promise<ContractDraft | null> {
    return this.repo.findByPartnerInstrument(instrumentId);
  }

  /**
   * The partner contract's draft: the saved one, or a fresh one from the base
   * text with its terms. Reading never fails on the contract's situation;
   * changing does (assertPartnerEditable).
   */
  async openForPartnerContract(partnerContractId: string, actor: ContractDraftActor): Promise<ContractDraft> {
    const existing = await this.repo.findByPartnerContract(partnerContractId);
    if (existing) return existing;
    if (!this.buildPartnerBody) throw new ValidationError("Rascunho de contrato de parceiro indisponível.");
    const html = await this.buildPartnerBody(partnerContractId);
    return this.repo.createOrGetForPartnerContract(partnerContractId, {
      html,
      via: "template",
      userId: actor.userId,
      history: [],
    });
  }

  /** The partner contract's draft, when there is one (no creation). */
  findForPartnerContract(partnerContractId: string): Promise<ContractDraft | null> {
    return this.repo.findByPartnerContract(partnerContractId);
  }

  private async guard(draft: ContractDraft): Promise<void> {
    if (draft.partnerContractId && this.assertPartnerEditable) {
      await this.assertPartnerEditable(draft.partnerContractId);
    }
    if (draft.partnerInstrumentId && this.assertPartnerEditable && this.partnerInstruments) {
      await this.assertPartnerEditable(await this.partnerInstruments.contractOf(draft.partnerInstrumentId));
    }
  }

  /** The rental's draft for this template: the saved one, or a fresh one from the template. */
  async open(rentalId: string, templateId: string, actor: ContractDraftActor): Promise<ContractDraft> {
    await this.assertContractable(rentalId);
    const existing = await this.repo.findByRentalTemplate(rentalId, templateId);
    if (existing) return existing;
    const html = await this.buildBody(rentalId, templateId);
    return this.repo.createOrGet(rentalId, templateId, {
      html,
      via: "template",
      userId: actor.userId,
      history: [],
    });
  }

  async get(id: string): Promise<ContractDraft> {
    const draft = await this.repo.findById(id);
    if (!draft) throw new NotFoundError("Rascunho de contrato", id);
    return draft;
  }

  /** Saves the whole text (the editor), if nobody saved since `expectedVersion`. */
  async save(id: string, html: string, expectedVersion: number, actor: ContractDraftActor): Promise<ContractDraft> {
    const current = await this.get(id);
    await this.guard(current);
    if (current.version !== expectedVersion) throw this.conflict(current);
    const next = this.clean(html);
    if (next === current.html) return current;
    return this.write(current, next, actor);
  }

  /**
   * Applies a change computed from the CURRENT text (an AI tool): when a
   * person saves in between, it re-reads and re-applies, so neither side
   * loses its edit. The transform throws when it no longer applies.
   */
  async edit(id: string, transform: (html: string) => string, actor: ContractDraftActor): Promise<ContractDraft> {
    for (let attempt = 1; ; attempt++) {
      const current = await this.get(id);
      if (attempt === 1) await this.guard(current);
      const next = this.clean(transform(current.html));
      if (next === current.html) return current;
      const saved = await this.repo.saveIfVersion(current.id, current.version, {
        html: next,
        via: actor.via,
        userId: actor.userId,
        history: pushRevision(current, new Date()),
      });
      if (saved) {
        this.announce(saved);
        return saved;
      }
      if (attempt >= EDIT_ATTEMPTS) throw this.conflict(await this.get(id));
    }
  }

  /** Back to the text before the last change (the change is dropped). */
  async undo(id: string, expectedVersion: number, actor: ContractDraftActor): Promise<ContractDraft> {
    const current = await this.get(id);
    await this.guard(current);
    if (current.version !== expectedVersion) throw this.conflict(current);
    const previous = current.history.at(-1);
    if (!previous) throw new ValidationError("Não há alteração para desfazer.");
    const saved = await this.repo.saveIfVersion(current.id, current.version, {
      html: previous.html,
      via: actor.via,
      userId: actor.userId,
      history: current.history.slice(0, -1),
    });
    if (!saved) throw this.conflict(await this.get(id));
    this.announce(saved);
    return saved;
  }

  /** Starts over from the template (the current text stays in the history: undoable). */
  async reset(id: string, expectedVersion: number, actor: ContractDraftActor): Promise<ContractDraft> {
    const current = await this.get(id);
    await this.guard(current);
    if (current.version !== expectedVersion) throw this.conflict(current);
    const html = current.partnerContractId
      ? await this.buildPartnerBody!(current.partnerContractId)
      : current.partnerInstrumentId
        ? await this.partnerInstruments!.buildBody(current.partnerInstrumentId)
        : await this.buildBody(current.rentalId as string, current.templateId as string);
    if (html === current.html) return current;
    return this.write(current, html, actor);
  }

  /**
   * The parties of the rental changed (an additional driver came in): every
   * draft of it is rebuilt from the template, so the new clauses and signers
   * are not missed. The old text stays in the history (undoable).
   */
  async rebuildForRental(rentalId: string, actor: ContractDraftActor): Promise<number> {
    let rebuilt = 0;
    for (const draft of await this.repo.findByRental(rentalId)) {
      if (!draft.templateId) continue;
      const html = await this.buildBody(rentalId, draft.templateId);
      if (html === draft.html) continue;
      await this.write(draft, html, actor);
      rebuilt += 1;
    }
    return rebuilt;
  }

  /** The contract was generated: its drafts are done. */
  async discardForRental(rentalId: string): Promise<void> {
    await this.repo.deleteByRental(rentalId);
  }

  private async write(current: ContractDraft, html: string, actor: ContractDraftActor): Promise<ContractDraft> {
    const now = new Date();
    // The editor autosaves while the person types: one revision per typing
    // session, not one per pause — or the AI's change would scroll out of
    // the history in a minute.
    const typing =
      actor.via === "editor" &&
      current.updatedVia === "editor" &&
      current.updatedByUserId === actor.userId &&
      now.getTime() - current.updatedAt.getTime() < EDITOR_COALESCE_MS;
    const saved = await this.repo.saveIfVersion(current.id, current.version, {
      html,
      via: actor.via,
      userId: actor.userId,
      history: typing ? current.history : pushRevision(current, now),
    });
    if (!saved) throw this.conflict(await this.get(current.id));
    this.announce(saved);
    return saved;
  }

  private clean(html: string): string {
    const next = this.sanitize(html);
    if (!next.trim()) throw new ValidationError("O contrato ficaria vazio.");
    if (next.length > CONTRACT_DRAFT_MAX_HTML) throw new ValidationError("O contrato ficou grande demais.");
    return next;
  }

  private conflict(current: ContractDraft): ConflictError {
    return new ConflictError("O rascunho mudou em outro lugar. Carregue a versão nova e refaça o ajuste.", {
      version: String(current.version),
    });
  }

  private announce(draft: ContractDraft): void {
    this.events.publish({
      type: "contract_draft.updated",
      payload: {
        id: draft.id,
        rentalId: draft.rentalId,
        templateId: draft.templateId,
        partnerContractId: draft.partnerContractId,
        version: draft.version,
        via: draft.updatedVia,
      },
    });
  }
}
