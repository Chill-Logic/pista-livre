/** Where a tool runs: the in-app chat (with the open document) or MCP clients. */
export type AiChannel = "chat" | "mcp";

/** read = looks at data; draft = edits the document open in the editor (never saved). */
export type AiToolKind = "read" | "draft";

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
}

/** The document a chat is editing (draft tools change `html` in place). */
export interface AiToolDocument {
  mode: "contract" | "proposal";
  html: string;
}

export interface AiToolContext {
  channel: AiChannel;
  userId: string;
  /** The OAuth app behind an MCP call (null = the system's own chat). */
  clientId: string | null;
  /** Only in the chat: the open document. */
  document?: AiToolDocument;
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
