import type {
  AiAuditEntry,
  AiAuditFilter,
  AiAuditRecord,
  AiGapQuery,
  AiGapResolution,
  AiStaffMember,
  AiUserOverrides,
} from "./ai-tool.entity";

export interface AiPermissionRepository {
  /** role → tool → on/off, as the admin saved it (a tool without a row = its default). */
  roleGrants(): Promise<Map<string, Map<string, boolean>>>;
  /** Replaces the role's grants: every tool of the catalog, explicit. */
  setRoleGrants(role: string, grants: Record<string, boolean>): Promise<void>;
  userOverrides(userId: string): Promise<AiUserOverrides>;
  allUserOverrides(): Promise<Map<string, AiUserOverrides>>;
  setUserOverrides(userId: string, overrides: AiUserOverrides, byUserId: string): Promise<void>;
  staff(): Promise<AiStaffMember[]>;
  staffById(id: string): Promise<AiStaffMember | null>;
  audit(record: AiAuditRecord): Promise<void>;
  listAudit(filter: AiAuditFilter, page: number, pageSize: number): Promise<{ items: AiAuditEntry[]; total: number }>;
  findAudit(id: string): Promise<AiAuditEntry | null>;
  /** The questions the AI reported unanswered (method gap.report), newest first. */
  gapReports(query: AiGapQuery, take: number): Promise<AiAuditEntry[]>;
  /** Resolutions of these gap rows (missing id = open). */
  gapResolutions(auditLogIds: string[]): Promise<AiGapResolution[]>;
  resolveGap(auditLogId: string, byUserId: string, note: string | null): Promise<void>;
  reopenGap(auditLogId: string): Promise<void>;
  /** Tool calls refused for lack of permission, newest first. */
  deniedCalls(query: AiGapQuery, take: number): Promise<AiAuditEntry[]>;
}
