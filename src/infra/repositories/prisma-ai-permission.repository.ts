import type { Prisma, PrismaClient } from "@prisma/client";
import type { AiPermissionRepository } from "@/core/ai-tools/ai-permission.repository";
import { AI_GAP_METHOD } from "@/core/ai-tools/ai-tool.entity";
import type {
  AiAuditChannel,
  AiAuditEntry,
  AiAuditFilter,
  AiAuditRecord,
  AiGapQuery,
  AiGapResolution,
  AiStaffMember,
  AiUserOverrides,
} from "@/core/ai-tools/ai-tool.entity";

/**
 * Stored IN FULL (the owner wants everything). The only cap is a guard
 * against a runaway payload: past 1 MB the row keeps the first 1 MB, marked.
 */
const AUDIT_MAX = 1_000_000;
function auditJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  const json = JSON.stringify(value);
  if (json === undefined) return undefined;
  if (json.length <= AUDIT_MAX) return JSON.parse(json) as Prisma.InputJsonValue;
  return { truncated: true, bytes: json.length, preview: json.slice(0, AUDIT_MAX) };
}

/** How the runner words a refused tool (see runAiTool) and marks a gap report. */
const DENIED_PREFIX = "Sem permissão para a ferramenta";

const period = (q: AiGapQuery): Prisma.AiAuditLogWhereInput =>
  q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) } } : {};

type AuditRow = Prisma.AiAuditLogGetPayload<Record<string, never>>;

export class PrismaAiPermissionRepository implements AiPermissionRepository {
  constructor(private readonly db: PrismaClient) {}

  async roleGrants(): Promise<Map<string, Map<string, boolean>>> {
    const rows = await this.db.aiRoleGrant.findMany({ orderBy: { tool: "asc" } });
    const map = new Map<string, Map<string, boolean>>();
    for (const r of rows) {
      const tools = map.get(r.role) ?? new Map<string, boolean>();
      tools.set(r.tool, r.granted);
      map.set(r.role, tools);
    }
    return map;
  }

  async setRoleGrants(role: string, grants: Record<string, boolean>): Promise<void> {
    await this.db.$transaction([
      this.db.aiRoleGrant.deleteMany({ where: { role } }),
      this.db.aiRoleGrant.createMany({
        data: Object.entries(grants).map(([tool, granted]) => ({ role, tool, granted })),
      }),
    ]);
  }

  async userOverrides(userId: string): Promise<AiUserOverrides> {
    const rows = await this.db.aiUserGrant.findMany({ where: { userId }, orderBy: { tool: "asc" } });
    return {
      allow: rows.filter((r) => r.allowed).map((r) => r.tool),
      deny: rows.filter((r) => !r.allowed).map((r) => r.tool),
    };
  }

  async allUserOverrides(): Promise<Map<string, AiUserOverrides>> {
    const rows = await this.db.aiUserGrant.findMany({ orderBy: { tool: "asc" } });
    const map = new Map<string, AiUserOverrides>();
    for (const r of rows) {
      const own = map.get(r.userId) ?? { allow: [], deny: [] };
      (r.allowed ? own.allow : own.deny).push(r.tool);
      map.set(r.userId, own);
    }
    return map;
  }

  async setUserOverrides(userId: string, overrides: AiUserOverrides, byUserId: string): Promise<void> {
    await this.db.$transaction([
      this.db.aiUserGrant.deleteMany({ where: { userId } }),
      this.db.aiUserGrant.createMany({
        data: [
          ...overrides.allow.map((tool) => ({ userId, tool, allowed: true, updatedByUserId: byUserId })),
          ...overrides.deny.map((tool) => ({ userId, tool, allowed: false, updatedByUserId: byUserId })),
        ],
      }),
    ]);
  }

  async staff(): Promise<AiStaffMember[]> {
    const rows = await this.db.user.findMany({
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    });
    return rows.map((r) => ({ id: r.id, name: r.name, role: r.role }));
  }

  async staffById(id: string): Promise<AiStaffMember | null> {
    const r = await this.db.user.findUnique({ where: { id }, select: { id: true, name: true, role: true } });
    return r ? { id: r.id, name: r.name, role: r.role } : null;
  }

  async audit(r: AiAuditRecord): Promise<void> {
    await this.db.aiAuditLog.create({
      data: {
        channel: r.channel,
        method: r.method,
        tool: r.tool ?? null,
        userId: r.userId ?? null,
        clientId: r.clientId ?? null,
        grantId: r.grantId ?? null,
        ip: r.ip ?? null,
        userAgent: r.userAgent?.slice(0, 500) ?? null,
        input: auditJson(r.input),
        output: auditJson(r.output),
        ok: r.ok,
        error: r.error ?? null,
        durationMs: r.durationMs ?? 0,
      },
    });
  }

  async listAudit(filter: AiAuditFilter, page: number, pageSize: number): Promise<{ items: AiAuditEntry[]; total: number }> {
    const where: Prisma.AiAuditLogWhereInput = {
      ...(filter.channel ? { channel: filter.channel } : {}),
      ...(filter.userId ? { userId: filter.userId } : {}),
      ...(filter.clientId ? { clientId: filter.clientId } : {}),
      ...(filter.tool ? { tool: filter.tool } : {}),
      ...(filter.ok !== undefined ? { ok: filter.ok } : {}),
      ...(filter.from || filter.to
        ? { createdAt: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lt: filter.to } : {}) } }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.aiAuditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
      this.db.aiAuditLog.count({ where }),
    ]);
    return { items: await this.entries(rows), total };
  }

  async gapReports(query: AiGapQuery, take: number): Promise<AiAuditEntry[]> {
    const rows = await this.db.aiAuditLog.findMany({
      where: { method: AI_GAP_METHOD, ...period(query) },
      orderBy: { createdAt: "desc" },
      take,
    });
    return this.entries(rows);
  }

  async gapResolutions(auditLogIds: string[]): Promise<AiGapResolution[]> {
    if (!auditLogIds.length) return [];
    const rows = await this.db.aiGapResolution.findMany({ where: { auditLogId: { in: auditLogIds } } });
    const userIds = [...new Set(rows.flatMap((r) => (r.resolvedByUserId ? [r.resolvedByUserId] : [])))];
    const users = userIds.length
      ? await this.db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
      : [];
    const nameOf = new Map(users.map((u) => [u.id, u.name]));
    return rows.map((r) => ({
      auditLogId: r.auditLogId,
      resolvedAt: r.resolvedAt,
      resolvedByName: r.resolvedByUserId ? (nameOf.get(r.resolvedByUserId) ?? null) : null,
      note: r.note,
    }));
  }

  async resolveGap(auditLogId: string, byUserId: string, note: string | null): Promise<void> {
    await this.db.aiGapResolution.upsert({
      where: { auditLogId },
      create: { auditLogId, resolvedByUserId: byUserId, note },
      update: { resolvedByUserId: byUserId, note, resolvedAt: new Date() },
    });
  }

  async reopenGap(auditLogId: string): Promise<void> {
    await this.db.aiGapResolution.deleteMany({ where: { auditLogId } });
  }

  async deniedCalls(query: AiGapQuery, take: number): Promise<AiAuditEntry[]> {
    const rows = await this.db.aiAuditLog.findMany({
      where: { ok: false, error: { startsWith: DENIED_PREFIX }, ...period(query) },
      orderBy: { createdAt: "desc" },
      take,
    });
    return this.entries(rows);
  }

  async findAudit(id: string): Promise<AiAuditEntry | null> {
    const row = await this.db.aiAuditLog.findUnique({ where: { id } });
    return row ? (await this.entries([row]))[0] : null;
  }

  // Names of people and apps in two queries (no FK: the log outlives them).
  private async entries(rows: AuditRow[]): Promise<AiAuditEntry[]> {
    const userIds = [...new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])))];
    const clientIds = [...new Set(rows.flatMap((r) => (r.clientId ? [r.clientId] : [])))];
    const [users, clients] = await Promise.all([
      userIds.length ? this.db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
      clientIds.length
        ? this.db.oAuthClient.findMany({ where: { id: { in: clientIds } }, select: { id: true, name: true } })
        : [],
    ]);
    const userNames = new Map(users.map((u) => [u.id, u.name]));
    const clientNames = new Map(clients.map((c) => [c.id, c.name]));
    return rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      channel: r.channel as AiAuditChannel,
      method: r.method,
      tool: r.tool,
      userId: r.userId,
      userName: r.userId ? (userNames.get(r.userId) ?? null) : null,
      clientId: r.clientId,
      clientName: r.clientId ? (clientNames.get(r.clientId) ?? null) : null,
      grantId: r.grantId,
      ip: r.ip,
      userAgent: r.userAgent,
      input: r.input,
      output: r.output,
      ok: r.ok,
      error: r.error,
      durationMs: r.durationMs,
    }));
  }
}
