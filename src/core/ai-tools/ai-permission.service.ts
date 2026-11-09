import { NotFoundError, ValidationError } from "../shared/errors";
import type { AiPermissionRepository } from "./ai-permission.repository";
import {
  AI_STAFF_ROLES,
  type AiChannel,
  type AiAuditEntry,
  type AiAuditFilter,
  type AiAuditRecord,
  type AiStaffMember,
  type AiToolInfo,
  type AiUserOverrides,
} from "./ai-tool.entity";

export interface AiPermissionsOverview {
  tools: AiToolInfo[];
  /** Each role's default tools. */
  roles: Record<string, string[]>;
  users: (AiStaffMember & AiUserOverrides & { effective: string[] })[];
}

/**
 * Who may call which AI tool (`getPermissions`). Per ROLE (the default — every
 * tool until the admin changes it) and per PERSON (allow/deny over the role).
 * The ONLY gate: the chat and the MCP server both ask `effectiveTools` before
 * offering a tool, and the runner checks again before running it.
 */
export class AiPermissionService {
  constructor(
    private readonly repo: AiPermissionRepository,
    /** The catalog — the universe grants refer to. */
    private readonly catalog: () => AiToolInfo[],
  ) {}

  /** A person's tools on a channel: role default ± their overrides. */
  async effectiveTools(userId: string, role: string, channel: AiChannel): Promise<AiToolInfo[]> {
    const [roles, overrides] = await Promise.all([this.repo.roleGrants(), this.repo.userOverrides(userId)]);
    const names = this.resolve(this.roleDefault(roles, role), overrides);
    return this.catalog().filter((t) => t.channels.includes(channel) && names.has(t.name));
  }

  /** Admin screen: the catalog, each role's default and every person's tools. */
  async overview(): Promise<AiPermissionsOverview> {
    const [roles, overrides, staff] = await Promise.all([
      this.repo.roleGrants(),
      this.repo.allUserOverrides(),
      this.repo.staff(),
    ]);
    return {
      tools: this.catalog(),
      roles: Object.fromEntries(AI_STAFF_ROLES.map((role) => [role, this.roleDefault(roles, role)])),
      users: staff.map((member) => {
        const own = overrides.get(member.id) ?? { allow: [], deny: [] };
        return {
          ...member,
          ...own,
          effective: [...this.resolve(this.roleDefault(roles, member.role), own)].sort(),
        };
      }),
    };
  }

  async setRoleTools(role: string, tools: string[]): Promise<void> {
    if (!(AI_STAFF_ROLES as readonly string[]).includes(role)) {
      throw new ValidationError("Dados inválidos", { role: "Papel inválido" });
    }
    await this.repo.setRoleGrants(role, this.checkTools(tools));
  }

  /** A person's adjustments: `allow` adds to the role's default, `deny` takes away. */
  async setUserOverrides(userId: string, overrides: AiUserOverrides, byUserId: string): Promise<void> {
    if (!(await this.repo.staffById(userId))) throw new NotFoundError("User", userId);
    const allow = this.checkTools(overrides.allow ?? []);
    const deny = this.checkTools(overrides.deny ?? []).filter((t) => !allow.includes(t));
    await this.repo.setUserOverrides(userId, { allow, deny }, byUserId);
  }

  /** Best-effort audit: never breaks what is being audited. */
  async audit(record: AiAuditRecord): Promise<void> {
    try {
      await this.repo.audit(record);
    } catch (error) {
      console.warn(`[ai-audit] Falha ao registrar ${record.channel} ${record.method}: ${String(error)}`);
    }
  }

  listAudit(filter: AiAuditFilter, page: number, pageSize: number): Promise<{ items: AiAuditEntry[]; total: number }> {
    return this.repo.listAudit(filter, page, pageSize);
  }

  async auditEntry(id: string): Promise<AiAuditEntry> {
    const entry = await this.repo.findAudit(id);
    if (!entry) throw new NotFoundError("AiAuditLog", id);
    return entry;
  }

  /** Not configured yet = every tool (what each role had before the screen existed). */
  private roleDefault(roles: Map<string, string[]>, role: string): string[] {
    const known = new Set(this.catalog().map((t) => t.name));
    return (roles.get(role) ?? [...known]).filter((t) => known.has(t));
  }

  private resolve(base: string[], overrides: AiUserOverrides): Set<string> {
    const names = new Set(base);
    for (const t of overrides.allow) names.add(t);
    for (const t of overrides.deny) names.delete(t);
    return names;
  }

  private checkTools(tools: string[]): string[] {
    const known = new Set(this.catalog().map((t) => t.name));
    const unknown = tools.filter((t) => !known.has(t));
    if (unknown.length) {
      throw new ValidationError("Dados inválidos", { tools: `Ferramenta inválida: ${unknown.join(", ")}` });
    }
    return [...new Set(tools)];
  }
}
