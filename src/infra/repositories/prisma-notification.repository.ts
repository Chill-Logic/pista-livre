import {
  DEFAULT_GROUP_NOTICE_SETTINGS,
  type GroupNoticeSettings,
  type GroupNoticeStore,
} from "@/core/notifications/group-notices";
import { Prisma, type PrismaClient } from "@prisma/client";
import type {
  NotificationPreference,
  NotificationRecord,
  NotificationStaffMember,
  PushSubscriptionInput,
  PushSubscriptionRecord,
} from "@/core/notifications/notification.entity";
import type { NotificationRepository } from "@/core/notifications/notification.repository";

const CONFIG_ID = "default";

const toRecord = (row: {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string | null;
  url: string | null;
  readAt: Date | null;
  createdAt: Date;
}): NotificationRecord => ({
  id: row.id,
  userId: row.userId,
  type: row.type,
  title: row.title,
  body: row.body,
  url: row.url,
  readAt: row.readAt,
  createdAt: row.createdAt,
});

export class PrismaNotificationRepository implements NotificationRepository, GroupNoticeStore {
  async groupSettings(): Promise<GroupNoticeSettings> {
    const row = await this.db.notificationConfig.findUnique({ where: { id: CONFIG_ID } });
    return {
      groupId: row?.whatsappGroupId ?? DEFAULT_GROUP_NOTICE_SETTINGS.groupId,
      types: row?.whatsappTypes ?? DEFAULT_GROUP_NOTICE_SETTINGS.types,
      dueSoonMonthlyDays: row?.dueSoonMonthlyDays ?? DEFAULT_GROUP_NOTICE_SETTINGS.dueSoonMonthlyDays,
      dueSoonWeeklyDays: row?.dueSoonWeeklyDays ?? DEFAULT_GROUP_NOTICE_SETTINGS.dueSoonWeeklyDays,
      dueSoonMonthlyEvery: row?.dueSoonMonthlyEvery ?? null,
      dueSoonWeeklyEvery: row?.dueSoonWeeklyEvery ?? null,
    };
  }

  async saveGroupSettings(s: GroupNoticeSettings): Promise<void> {
    const data = {
      whatsappGroupId: s.groupId,
      whatsappTypes: s.types,
      dueSoonMonthlyDays: s.dueSoonMonthlyDays,
      dueSoonWeeklyDays: s.dueSoonWeeklyDays,
      dueSoonMonthlyEvery: s.dueSoonMonthlyEvery,
      dueSoonWeeklyEvery: s.dueSoonWeeklyEvery,
    };
    await this.db.notificationConfig.upsert({ where: { id: CONFIG_ID }, create: { id: CONFIG_ID, ...data }, update: data });
  }

  async claimGroupNotice(key: string): Promise<boolean> {
    try {
      await this.db.groupNotice.create({ data: { dedupKey: key.slice(0, 300) } });
      return true;
    } catch {
      return false; // already sent (unique key)
    }
  }

  constructor(private readonly db: PrismaClient) {}

  async staff(): Promise<NotificationStaffMember[]> {
    const rows = await this.db.user.findMany({
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    });
    return rows.map((r) => ({ id: r.id, name: r.name, role: r.role }));
  }

  async roleSettings(): Promise<Map<string, Map<string, boolean>>> {
    const rows = await this.db.notificationRoleSetting.findMany();
    const out = new Map<string, Map<string, boolean>>();
    for (const r of rows) {
      const byType = out.get(r.role) ?? new Map<string, boolean>();
      byType.set(r.type, r.allowed);
      out.set(r.role, byType);
    }
    return out;
  }

  async setRoleSettings(role: string, allowed: Record<string, boolean>): Promise<void> {
    await this.db.$transaction(
      Object.entries(allowed).map(([type, value]) =>
        this.db.notificationRoleSetting.upsert({
          where: { role_type: { role, type } },
          create: { role, type, allowed: value },
          update: { allowed: value },
        }),
      ),
    );
  }

  async userSettings(userId: string): Promise<Map<string, NotificationPreference>> {
    const rows = await this.db.notificationUserSetting.findMany({ where: { userId } });
    return new Map(rows.map((r) => [r.type, { enabled: r.enabled, push: r.push }]));
  }

  async settingsForType(type: string): Promise<Map<string, NotificationPreference>> {
    const rows = await this.db.notificationUserSetting.findMany({ where: { type } });
    return new Map(rows.map((r) => [r.userId, { enabled: r.enabled, push: r.push }]));
  }

  async setUserSettings(userId: string, settings: Record<string, NotificationPreference>): Promise<void> {
    await this.db.$transaction(
      Object.entries(settings).map(([type, value]) =>
        this.db.notificationUserSetting.upsert({
          where: { userId_type: { userId, type } },
          create: { userId, type, enabled: value.enabled, push: value.push },
          update: { enabled: value.enabled, push: value.push },
        }),
      ),
    );
  }

  async create(input: {
    userId: string;
    type: string;
    title: string;
    body: string | null;
    url: string | null;
    dedupKey: string | null;
  }): Promise<NotificationRecord | null> {
    try {
      return toRecord(await this.db.notification.create({ data: input }));
    } catch (error) {
      // Same person + same dedup key: already told.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
      if ((error as { code?: string }).code === "P2002") return null;
      throw error;
    }
  }

  async list(userId: string, limit: number, before: Date | null): Promise<NotificationRecord[]> {
    const rows = await this.db.notification.findMany({
      where: { userId, ...(before ? { createdAt: { lt: before } } : {}) },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return rows.map(toRecord);
  }

  unreadCount(userId: string): Promise<number> {
    return this.db.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, ids: string[] | null): Promise<void> {
    await this.db.notification.updateMany({
      where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
      data: { readAt: new Date() },
    });
  }

  async subscriptions(userId: string): Promise<PushSubscriptionRecord[]> {
    const rows = await this.db.pushSubscription.findMany({ where: { userId } });
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      endpoint: r.endpoint,
      p256dh: r.p256dh,
      auth: r.auth,
      userAgent: r.userAgent,
    }));
  }

  async saveSubscription(userId: string, input: PushSubscriptionInput): Promise<void> {
    // The same device signing in as someone else moves to that person.
    await this.db.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: { userId, ...input, userAgent: input.userAgent ?? null },
      update: { userId, p256dh: input.p256dh, auth: input.auth, userAgent: input.userAgent ?? null },
    });
  }

  async removeSubscription(endpoint: string): Promise<void> {
    await this.db.pushSubscription.deleteMany({ where: { endpoint } });
  }

  async touchSubscription(id: string): Promise<void> {
    await this.db.pushSubscription.update({ where: { id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }

  async digestHour(): Promise<number> {
    const row = await this.db.notificationConfig.findUnique({ where: { id: CONFIG_ID } });
    return row?.digestHour ?? 8;
  }

  async setDigestHour(hour: number): Promise<void> {
    await this.db.notificationConfig.upsert({
      where: { id: CONFIG_ID },
      create: { id: CONFIG_ID, digestHour: hour },
      update: { digestHour: hour },
    });
  }

  async claimDigest(day: string): Promise<boolean> {
    await this.db.notificationConfig.upsert({
      where: { id: CONFIG_ID },
      create: { id: CONFIG_ID },
      update: {},
    });
    // Atomic: only the first caller of the day flips it.
    const { count } = await this.db.notificationConfig.updateMany({
      where: { id: CONFIG_ID, OR: [{ lastDigestOn: null }, { lastDigestOn: { not: day } }] },
      data: { lastDigestOn: day },
    });
    return count === 1;
  }
}
