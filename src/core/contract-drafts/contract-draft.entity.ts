/** Who made a draft's last change: a person in the editor, the in-app chat, an MCP client, or the template itself. */
export const CONTRACT_DRAFT_VIAS = ["editor", "chat", "mcp", "template"] as const;
export type ContractDraftVia = (typeof CONTRACT_DRAFT_VIAS)[number];

/** An earlier version, kept so a change (the AI's, above all) can be undone. */
export interface ContractDraftRevision {
  version: number;
  html: string;
  via: ContractDraftVia;
  userId: string | null;
  at: string;
}

/**
 * The text of a contract while it is being reviewed — a rental's (rentalId +
 * templateId) or a partner's (partnerContractId) — kept on the server so the
 * editor, the chat and MCP clients all work on the SAME text.
 * `version` goes up on every save: a save that read an older version is
 * refused (optimistic concurrency), never silently overwrites.
 */
export interface ContractDraft {
  id: string;
  rentalId: string | null;
  templateId: string | null;
  partnerContractId: string | null;
  /** Another document of a partner contract (e.g. the contribution term). */
  partnerInstrumentId: string | null;
  html: string;
  version: number;
  updatedVia: ContractDraftVia;
  updatedByUserId: string | null;
  /** Oldest first, newest last; capped at HISTORY_LIMIT. */
  history: ContractDraftRevision[];
  createdAt: Date;
  updatedAt: Date;
}

export const CONTRACT_DRAFT_HISTORY_LIMIT = 20;

/** The draft's history after replacing `draft.html` (the old text becomes a revision). */
export function pushRevision(draft: ContractDraft, at: Date): ContractDraftRevision[] {
  const revision: ContractDraftRevision = {
    version: draft.version,
    html: draft.html,
    via: draft.updatedVia,
    userId: draft.updatedByUserId,
    at: at.toISOString(),
  };
  return [...draft.history, revision].slice(-CONTRACT_DRAFT_HISTORY_LIMIT);
}

export const asDraftVia = (value: unknown): ContractDraftVia =>
  CONTRACT_DRAFT_VIAS.includes(value as ContractDraftVia) ? (value as ContractDraftVia) : "editor";
