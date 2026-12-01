/** Where a tool runs: the in-app chat (with the open document) or MCP clients. */
export type AiChannel = "chat" | "mcp";

/**
 * read = looks at data; draft = edits the document open in the editor (never
 * saved); write = changes data, ALWAYS in two steps: the tool only proposes
 * (a pending action) and runs after the person confirms.
 */
export type AiToolKind = "read" | "draft" | "write";

/** Staff roles the assistant's grants are given to. */
export const AI_STAFF_ROLES = ["ADMIN", "AGENT"] as const;
export type AiStaffRole = (typeof AI_STAFF_ROLES)[number];

/** JSON Schema of a tool's input (what goes to the model / MCP `inputSchema`). */
export interface AiToolInputSchema {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

/** What the catalog says about a tool (no implementation): screens and grants. */
export interface AiToolInfo {
  name: string;
  /** Portuguese, for the admin screen and the chat's step list. */
  title: string;
  /** For the model: what it does and when to use it. */
  description: string;
  kind: AiToolKind;
  channels: AiChannel[];
  inputSchema: AiToolInputSchema;
  /**
   * Off until the admin turns it on (sensitive reads and every write): a role
   * gets it only once checked, even a role never configured.
   */
  defaultOff: boolean;
  /** Where it belongs, for the admin screen ("Financeiro", "Comercial"…). */
  area: string;
  /** Everyone has it, always (not on the permissions screen): e.g. reporting a gap. */
  alwaysOn: boolean;
  /**
   * Only looks (MCP `readOnlyHint`). A read that leaves a record behind — the
   * exported spreadsheet saved in the history — is not: runs right away, but
   * says so.
   */
  readOnly: boolean;
}

/** The document a chat is editing (draft tools change `html` in place). */
export interface AiToolDocument {
  mode: "contract" | "proposal" | "partner_contract";
  html: string;
  /** The contract draft saved on the server that this editor shows (rental contracts). */
  draftId?: string;
}

export interface AiToolContext {
  channel: AiChannel;
  userId: string;
  /** The OAuth app behind an MCP call (null = the system's own chat). */
  clientId: string | null;
  /** Only in the chat: the open document. */
  document?: AiToolDocument;
  /** The chat through the WhatsApp bot: no screen, writes are approved by talking. */
  surface?: "whatsapp";
  /**
   * WhatsApp group the message came from (`wa:<clientId>:<chatId>`): a write
   * proposed here can be decided by someone else of the team, only here.
   */
  conversationKey?: string;
  /** WhatsApp private chat (only the person reads the answer). Unknown = treated as not private. */
  privateChat?: boolean;
  /**
   * WhatsApp: the number that wrote. May be one of the person's extra phones
   * (the company mobile): what it may read is decided by THIS number.
   */
  actingPhone?: string;
}

export type AiAuditChannel = AiChannel | "oauth" | "admin";

/**
 * One audited event — everything, in full (owner's decision: nothing is
 * secret from the admin): MCP requests, the chat's tool calls, OAuth events.
 */
export interface AiAuditRecord {
  channel: AiAuditChannel;
  /** MCP JSON-RPC method, "tools/call" in the chat, or the OAuth event. */
  method: string;
  tool?: string | null;
  userId?: string | null;
  clientId?: string | null;
  grantId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  input?: unknown;
  output?: unknown;
  ok: boolean;
  error?: string | null;
  durationMs?: number;
}

export interface AiAuditEntry {
  id: string;
  createdAt: Date;
  channel: AiAuditChannel;
  method: string;
  tool: string | null;
  userId: string | null;
  userName: string | null;
  clientId: string | null;
  clientName: string | null;
  grantId: string | null;
  ip: string | null;
  userAgent: string | null;
  input: unknown;
  output: unknown;
  ok: boolean;
  error: string | null;
  durationMs: number;
}

export interface AiAuditFilter {
  channel?: string;
  userId?: string;
  clientId?: string;
  tool?: string;
  ok?: boolean;
  from?: Date;
  to?: Date;
}

/** A staff member as the permissions screen lists them. */
export interface AiStaffMember {
  id: string;
  name: string;
  role: string;
}

/** A person's adjustments over their role's default. */
export interface AiUserOverrides {
  allow: string[];
  deny: string[];
}

/** Why a question went unanswered (registrar_pergunta_sem_resposta). */
export const AI_GAP_REASONS = ["sem_ferramenta", "sem_permissao", "dado_insuficiente"] as const;
export type AiGapReason = (typeof AI_GAP_REASONS)[number];

/** Audit rows the gaps screen reads (a period and a kind). */
export interface AiGapQuery {
  from?: Date;
  to?: Date;
  /** Which questions: still open (default), resolved, or all. */
  status?: AiGapStatus;
}

/** Audit method of a question the AI reported unanswered. */
export const AI_GAP_METHOD = "gap.report";

export const AI_GAP_STATUSES = ["open", "resolved", "all"] as const;
export type AiGapStatus = (typeof AI_GAP_STATUSES)[number];

/** An admin marked the question as handled (built, granted, or not to do). */
export interface AiGapResolution {
  auditLogId: string;
  resolvedAt: Date;
  resolvedByName: string | null;
  note: string | null;
}

/**
 * Lacunas (admin): what people asked and the server couldn't answer — the
 * questions the AI reported, and tool calls refused for lack of permission —
 * to know which tools to build or grant.
 */
export interface AiGapsReport {
  questions: {
    /** Of the chosen status in the period. */
    total: number;
    /** Open and resolved in the period, whatever the status filter. */
    open: number;
    resolved: number;
    byReason: { reason: string; count: number }[];
    /** Newest first, up to 100. */
    items: {
      id: string;
      createdAt: Date;
      channel: AiAuditChannel;
      userName: string | null;
      clientName: string | null;
      question: string;
      reason: string;
      detail: string | null;
      /** null = open. */
      resolution: Omit<AiGapResolution, "auditLogId"> | null;
    }[];
  };
  /** Refused tools, most refused first. */
  denied: { tool: string; count: number; people: string[]; lastAt: Date }[];
}
