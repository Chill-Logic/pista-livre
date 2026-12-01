import { NotFoundError, ValidationError } from "../shared/errors";
import type { AiPermissionRepository } from "./ai-permission.repository";
import {
  AI_GAP_METHOD,
  AI_STAFF_ROLES,
  type AiChannel,
  type AiAuditEntry,
  type AiAuditFilter,
  type AiAuditRecord,
  type AiGapQuery,
  type AiGapsReport,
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
 * Who may call which AI tool (`getPermissions`). Per ROLE (the default — each
 * tool's own default until the admin changes it: on, except sensitive reads
 * and writes) and per PERSON (allow/deny over the role).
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
    return this.catalog().filter((t) => t.channels.includes(channel) && (t.alwaysOn || names.has(t.name)));
  }

  /** Admin screen: the catalog, each role's default and every person's tools. */
  async overview(): Promise<AiPermissionsOverview> {
    const [roles, overrides, staff] = await Promise.all([
      this.repo.roleGrants(),
      this.repo.allUserOverrides(),
      this.repo.staff(),
    ]);
    return {
      // Always-on tools aren't a choice: off the screen.
      tools: this.catalog().filter((t) => !t.alwaysOn),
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
    const on = new Set(this.checkTools(tools));
    // Every tool explicit: what the admin saw is what stays, and a tool added
    // later follows its own default instead of this list.
    await this.repo.setRoleGrants(role, Object.fromEntries(this.catalog().filter((t) => !t.alwaysOn).map((t) => [t.name, on.has(t.name)])));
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

  /** Lacunas: the reported questions by reason, and the refused tools by count. */
  async gaps(query: AiGapQuery): Promise<AiGapsReport> {
    const [all, denied] = await Promise.all([
      this.repo.gapReports(query, 1000),
      this.repo.deniedCalls(query, 5000),
    ]);
    const resolutions = new Map(
      (await this.repo.gapResolutions(all.map((r) => r.id))).map((r) => [r.auditLogId, r]),
    );
    const status = query.status ?? "open";
    const reports = all.filter((r) =>
      status === "all" ? true : status === "resolved" ? resolutions.has(r.id) : !resolutions.has(r.id),
    );
    const field = (input: unknown, key: string) => {
      const value = typeof input === "object" && input !== null ? (input as Record<string, unknown>)[key] : null;
      return typeof value === "string" ? value : null;
    };
    const reasons = new Map<string, number>();
    for (const r of reports) {
      const reason = field(r.input, "motivo") ?? "sem_motivo";
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    }
    const tools = new Map<string, { count: number; people: Set<string>; lastAt: Date }>();
    for (const d of denied) {
      const tool = d.tool ?? "?";
      const entry = tools.get(tool) ?? { count: 0, people: new Set<string>(), lastAt: d.createdAt };
      entry.count += 1;
      if (d.userName) entry.people.add(d.userName);
      if (d.createdAt > entry.lastAt) entry.lastAt = d.createdAt;
      tools.set(tool, entry);
    }
    return {
      questions: {
        total: reports.length,
        open: all.filter((r) => !resolutions.has(r.id)).length,
        resolved: all.filter((r) => resolutions.has(r.id)).length,
        byReason: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
        items: reports.slice(0, 100).map((r) => ({
          id: r.id,
          createdAt: r.createdAt,
          channel: r.channel,
          userName: r.userName,
          clientName: r.clientName,
          question: field(r.input, "pergunta") ?? "",
          reason: field(r.input, "motivo") ?? "sem_motivo",
          detail: field(r.input, "detalhe"),
          resolution: (() => {
            const found = resolutions.get(r.id);
            return found ? { resolvedAt: found.resolvedAt, resolvedByName: found.resolvedByName, note: found.note } : null;
          })(),
        })),
      },
      denied: [...tools]
        .map(([tool, e]) => ({ tool, count: e.count, people: [...e.people].sort(), lastAt: e.lastAt }))
        .sort((a, b) => b.count - a.count),
    };
  }

  /** Marks a reported question as handled (or reopens it). Only gap rows. */
  async setGapResolved(
    auditLogId: string,
    resolved: boolean,
    byUserId: string,
    note: string | null = null,
  ): Promise<void> {
    const entry = await this.repo.findAudit(auditLogId);
    if (!entry || entry.method !== AI_GAP_METHOD) throw new NotFoundError("Lacuna", auditLogId);
    if (resolved) await this.repo.resolveGap(auditLogId, byUserId, note?.trim() || null);
    else await this.repo.reopenGap(auditLogId);
  }

  async auditEntry(id: string): Promise<AiAuditEntry> {
    const entry = await this.repo.findAudit(id);
    if (!entry) throw new NotFoundError("AiAuditLog", id);
    return entry;
  }

  /**
   * What the admin saved for the role; a tool never saved for it (a role never
   * configured, or a tool added since) follows the tool's default: on, except
   * sensitive reads and writes (`defaultOff`), which wait for the admin.
   */
  private roleDefault(roles: Map<string, Map<string, boolean>>, role: string): string[] {
    const saved = roles.get(role);
    return this.catalog()
      .filter((t) => !t.alwaysOn && (saved?.get(t.name) ?? !t.defaultOff))
      .map((t) => t.name);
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
