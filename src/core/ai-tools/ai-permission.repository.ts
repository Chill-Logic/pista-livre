import type {
  AiAuditEntry,
  AiAuditFilter,
  AiAuditRecord,
  AiStaffMember,
  AiUserOverrides,
} from "./ai-tool.entity";

export interface AiPermissionRepository {
  /** role → tools, only for roles the admin has configured (null = default). */
  roleGrants(): Promise<Map<string, string[]>>;
  setRoleGrants(role: string, tools: string[]): Promise<void>;
  userOverrides(userId: string): Promise<AiUserOverrides>;
  allUserOverrides(): Promise<Map<string, AiUserOverrides>>;
  setUserOverrides(userId: string, overrides: AiUserOverrides, byUserId: string): Promise<void>;
  staff(): Promise<AiStaffMember[]>;
  staffById(id: string): Promise<AiStaffMember | null>;
  audit(record: AiAuditRecord): Promise<void>;
  listAudit(filter: AiAuditFilter, page: number, pageSize: number): Promise<{ items: AiAuditEntry[]; total: number }>;
  findAudit(id: string): Promise<AiAuditEntry | null>;
}
