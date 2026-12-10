import type { PushSender } from "../ports/push-sender.port";
import { ValidationError } from "../shared/errors";
import {
  NOTIFICATION_STAFF_ROLES,
  NOTIFICATION_TYPES,
  TEST_NOTIFICATION_TYPE,
  type NotificationInput,
  type NotificationPreference,
  type NotificationRecord,
  type NotificationTypeInfo,
  type PushSubscriptionInput,
} from "./notification.entity";
import type { NotificationRepository } from "./notification.repository";
import { randomUUID } from "node:crypto";
import {
  DEFAULT_GROUP_NOTICE_SETTINGS,
  GROUP_RETRY_DELAYS_MS,
  type FailedGroupNotice,
  type GroupNoticeDraft,
  groupNoticeText,
  isTransientSendError,
  parseGroupNoticeSettings,
  type GroupNoticeSettings,
  STUCK_SENDING_MS,
  STUCK_SENDING_REASON,
  type GroupNoticeStore,
  type GroupSender,
} from "./group-notices";

/** A person's settings screen: the catalog, what their group allows and their choices. */
export interface MyNotificationSettings {
  types: (NotificationTypeInfo & NotificationPreference & { allowed: boolean })[];
  /** null = push not configured on the server (no VAPID keys). */
  pushPublicKey: string | null;
  digestHour: number;
  /** Devices with push on for this person. */
  devices: number;
}

/** The admin screen: the catalog, each group's allowed types and the digest hour. */
export interface NotificationAdminOverview {
  types: NotificationTypeInfo[];
  roles: Record<string, string[]>;
  digestHour: number;
}

/** Live delivery to the person's open screens (socket room `user:<id>`). */
export type NotificationRealtime = (userId: string, notification: NotificationRecord) => void;

/**
 * The bell and the push. `notify` is the ONLY way in: it resolves who gets it
 * (the admin's group layer ∩ the person's own choice), writes the bell record
 * (deduplicated per person) and, on top, pushes to the person's devices when
 * they want push for that type. A failure to push never loses the bell record.
 */
export class NotificationService {
  constructor(
    private readonly repo: NotificationRepository,
    private readonly push: PushSender | null,
    private readonly realtime: NotificationRealtime,
    /**
     * The WhatsApp group channel: the types the admin picked also go, ONCE per
     * event (deduplicated), to a group — on top of the bell, never instead.
     */
    private readonly group?: {
      store: GroupNoticeStore;
      send: GroupSender;
      appUrl: string | null;
      /** Waits between tries (tests pass zeros). */
      retryDelaysMs?: number[];
    },
  ) {}

  async groupSettings(): Promise<GroupNoticeSettings> {
    return this.group ? this.group.store.groupSettings() : DEFAULT_GROUP_NOTICE_SETTINGS;
  }

  async saveGroupSettings(input: unknown): Promise<GroupNoticeSettings> {
    if (!this.group) throw new ValidationError("Avisos no WhatsApp não estão disponíveis.");
    const settings = parseGroupNoticeSettings(input);
    await this.group.store.saveGroupSettings(settings);
    return settings;
  }

  /** "Enviar teste": a sample notice to the chosen group. */
  async sendGroupTest(): Promise<void> {
    const settings = await this.groupSettings();
    if (!this.group || !settings.groupId) throw new ValidationError("Escolha o grupo dos avisos e salve antes de testar.");
    await this.group.send(
      settings.groupId,
      groupNoticeText(
        { title: "Aviso de teste", body: "Os avisos do sistema escolhidos vão chegar aqui.", url: null },
        this.group.appUrl,
      ),
    );
  }

  /**
   * Marks these events as already sent to the group, without sending — the
   * first round of a new notice source (e.g. the bank lines) must not flood the
   * group with everything of the day. True when this call did the priming.
   */
  async primeGroupOnce(source: string, dedupKeys: string[]): Promise<boolean> {
    if (!this.group) return false;
    const settings = await this.group.store.groupSettings();
    if (!settings.groupId) return false;
    if (!(await this.group.store.claimGroupNotice(`${settings.groupId}:primed:${source}`))) return false;
    for (const k of dedupKeys) await this.group.store.claimGroupNotice(`${settings.groupId}:${k}`);
    return true;
  }

  /**
   * The group copy of a notice, when its type is picked (once per event). A
   * blink of the bridge or the tunnel is tried again on the spot; what still
   * fails is kept as FAILED with its text — sent again if the same event comes
   * back, or by the admin (Integrações › WhatsApp) — never lost in silence.
   */
  private async toGroup(input: NotificationInput): Promise<void> {
    if (!this.group) return;
    try {
      const settings = await this.group.store.groupSettings();
      if (!settings.groupId || !settings.types.includes(input.type)) return;
      const draft: GroupNoticeDraft = {
        // Without a dedup key every call is its own event (kept only to retry it).
        key: `${settings.groupId}:${input.dedupKey ?? `once:${randomUUID()}`}`,
        aliasKeys: (input.dedupAliases ?? []).map((k) => `${settings.groupId}:${k}`),
        chatId: settings.groupId,
        type: input.type,
        title: input.title,
        text: groupNoticeText(input, this.group.appUrl),
      };
      if (!(await this.group.store.startGroupNotice(draft))) return;
      await this.deliver(draft);
    } catch (error) {
      console.warn(`[notifications] aviso no grupo do WhatsApp falhou (${input.type}):`, (error as Error).message ?? error);
    }
  }

  /** Sends a started notice, trying again while the failure is transient, and records how it ended. */
  private async deliver(draft: GroupNoticeDraft): Promise<{ ok: true } | { ok: false; error: string }> {
    const group = this.group!;
    const delays = group.retryDelaysMs ?? GROUP_RETRY_DELAYS_MS;
    let attempts = 0;
    for (;;) {
      attempts += 1;
      try {
        await group.send(draft.chatId, draft.text);
        await group.store.finishGroupNotice(draft.key, { ok: true }, attempts);
        return { ok: true };
      } catch (error) {
        const message = (error as Error).message ?? String(error);
        const wait = delays[attempts - 1];
        if (wait === undefined || !isTransientSendError(error)) {
          await group.store.finishGroupNotice(draft.key, { ok: false, error: message.slice(0, 500) }, attempts);
          console.warn(`[notifications] aviso no grupo do WhatsApp falhou depois de ${attempts} tentativa(s) (${draft.type}): ${message}`);
          return { ok: false, error: message };
        }
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
    }
  }

  /**
   * The job's sweep: notices stuck "sending" for more than STUCK_SENDING_MS are
   * closed as FAILED — never sent again on their own (it may have gone out),
   * they show up in "Reenviar" for the admin. Returns how many.
   */
  async closeStuckGroupNotices(now: Date = new Date()): Promise<number> {
    if (!this.group) return 0;
    return this.group.store.closeStuckGroupNotices(new Date(now.getTime() - STUCK_SENDING_MS), STUCK_SENDING_REASON);
  }

  /** The notices the group never got (admin screen). */
  async failedGroupNotices(limit = 50): Promise<FailedGroupNotice[]> {
    return this.group ? this.group.store.failedGroupNotices(Math.min(Math.max(limit, 1), 200)) : [];
  }

  /**
   * "Reenviar": the admin sends a failed notice again, as it was written, to the
   * group set NOW (it may have changed since). Throws when it fails again.
   */
  async resendGroupNotice(key: string): Promise<void> {
    if (!this.group) throw new ValidationError("Avisos no WhatsApp não estão disponíveis.");
    const failed = await this.group.store.failedGroupNotice(key);
    if (!failed) throw new ValidationError("Esse aviso não está entre os que falharam (talvez já tenha sido reenviado).");
    const settings = await this.group.store.groupSettings();
    const draft = { ...failed, chatId: settings.groupId ?? failed.chatId };
    if (!(await this.group.store.startGroupNotice(draft))) {
      throw new ValidationError("Esse aviso já está sendo enviado.");
    }
    const result = await this.deliver(draft);
    if (!result.ok) throw new ValidationError(`Não foi de novo: ${result.error}`);
  }

  catalog(): NotificationTypeInfo[] {
    return NOTIFICATION_TYPES;
  }

  /** Who gets it, then bell for each, then push where wanted. Returns how many got it. */
  async notify(input: NotificationInput): Promise<number> {
    const isTest = input.type === TEST_NOTIFICATION_TYPE;
    if (!isTest && !NOTIFICATION_TYPES.some((t) => t.type === input.type)) {
      throw new ValidationError(`Tipo de notificação desconhecido: ${input.type}`);
    }
    const [staff, roles, prefs] = await Promise.all([
      this.repo.staff(),
      this.repo.roleSettings(),
      this.repo.settingsForType(input.type),
    ]);
    const only = input.userIds ? new Set(input.userIds) : null;
    const except = new Set(input.exceptUserIds ?? []);
    const recipients = staff.filter((member) => {
      if (only && !only.has(member.id)) return false;
      if (except.has(member.id)) return false;
      if (isTest) return true;
      return this.allowedFor(roles, member.role, input.type) && (prefs.get(member.id)?.enabled ?? true);
    });

    let delivered = 0;
    for (const member of recipients) {
      const record = await this.repo.create({
        userId: member.id,
        type: input.type,
        title: input.title,
        body: input.body ?? null,
        url: input.url ?? null,
        dedupKey: input.dedupKey ?? null,
        ...(input.dedupAliases?.length ? { dedupAliases: input.dedupAliases } : {}),
      });
      if (!record) continue; // already told (same dedup key)
      delivered += 1;
      this.realtime(member.id, record);
      if (isTest || (prefs.get(member.id)?.push ?? true)) {
        await this.pushTo(member.id, record);
      }
    }
    if (!isTest) await this.toGroup(input);
    return delivered;
  }

  list(userId: string, limit = 30, before: Date | null = null): Promise<NotificationRecord[]> {
    return this.repo.list(userId, Math.min(Math.max(limit, 1), 100), before);
  }

  unreadCount(userId: string): Promise<number> {
    return this.repo.unreadCount(userId);
  }

  markRead(userId: string, ids: string[] | null): Promise<void> {
    return this.repo.markRead(userId, ids && ids.length ? ids : null);
  }

  async mySettings(userId: string, role: string): Promise<MyNotificationSettings> {
    const [roles, mine, subscriptions, digestHour] = await Promise.all([
      this.repo.roleSettings(),
      this.repo.userSettings(userId),
      this.repo.subscriptions(userId),
      this.repo.digestHour(),
    ]);
    return {
      types: NOTIFICATION_TYPES.map((t) => ({
        ...t,
        allowed: this.allowedFor(roles, role, t.type),
        enabled: mine.get(t.type)?.enabled ?? true,
        push: mine.get(t.type)?.push ?? true,
      })),
      pushPublicKey: this.push?.publicKey ?? null,
      digestHour,
      devices: subscriptions.length,
    };
  }

  /** The person's choices (only known types; the group layer still applies on delivery). */
  async setMySettings(userId: string, settings: Record<string, Partial<NotificationPreference>>): Promise<void> {
    const known = new Set(NOTIFICATION_TYPES.map((t) => t.type));
    const current = await this.repo.userSettings(userId);
    const next: Record<string, NotificationPreference> = {};
    for (const [type, value] of Object.entries(settings)) {
      if (!known.has(type)) throw new ValidationError(`Tipo de notificação desconhecido: ${type}`);
      const before = current.get(type) ?? { enabled: true, push: true };
      next[type] = {
        enabled: value.enabled ?? before.enabled,
        push: value.push ?? before.push,
      };
    }
    await this.repo.setUserSettings(userId, next);
  }

  async adminOverview(): Promise<NotificationAdminOverview> {
    const [roles, digestHour] = await Promise.all([this.repo.roleSettings(), this.repo.digestHour()]);
    return {
      types: NOTIFICATION_TYPES,
      roles: Object.fromEntries(
        NOTIFICATION_STAFF_ROLES.map((role) => [
          role,
          NOTIFICATION_TYPES.filter((t) => this.allowedFor(roles, role, t.type)).map((t) => t.type),
        ]),
      ),
      digestHour,
    };
  }

  /** Every type explicit for the group: what the admin saw is what stays. */
  async setRoleTypes(role: string, allowed: string[]): Promise<void> {
    if (!(NOTIFICATION_STAFF_ROLES as readonly string[]).includes(role)) {
      throw new ValidationError("Dados inválidos", { role: "Grupo inválido" });
    }
    const on = new Set(allowed);
    await this.repo.setRoleSettings(
      role,
      Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t.type, on.has(t.type)])),
    );
  }

  async setDigestHour(hour: number): Promise<void> {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      throw new ValidationError("Dados inválidos", { digestHour: "Escolha uma hora de 0 a 23" });
    }
    await this.repo.setDigestHour(hour);
  }

  digestHour(): Promise<number> {
    return this.repo.digestHour();
  }

  claimDigest(day: string): Promise<boolean> {
    return this.repo.claimDigest(day);
  }

  async subscribe(userId: string, input: PushSubscriptionInput): Promise<void> {
    if (!input.endpoint?.startsWith("https://") || !input.p256dh || !input.auth) {
      throw new ValidationError("Assinatura de push inválida");
    }
    await this.repo.saveSubscription(userId, input);
  }

  unsubscribe(endpoint: string): Promise<void> {
    return this.repo.removeSubscription(endpoint);
  }

  /** "Enviar teste": a bell record + push to the person's own devices. */
  async sendTest(userId: string): Promise<{ devices: number }> {
    const devices = (await this.repo.subscriptions(userId)).length;
    await this.notify({
      type: TEST_NOTIFICATION_TYPE,
      title: "Notificações funcionando",
      body: devices
        ? "Se este aviso chegou no celular ou no computador, o push está ativo."
        : "O sininho está funcionando. Ative o push para receber também fora do sistema.",
      url: null,
      userIds: [userId],
    });
    return { devices };
  }

  private allowedFor(roles: Map<string, Map<string, boolean>>, role: string, type: string): boolean {
    return roles.get(role)?.get(type) ?? true;
  }

  private async pushTo(userId: string, record: NotificationRecord): Promise<void> {
    if (!this.push) return;
    const subscriptions = await this.repo.subscriptions(userId);
    await Promise.all(
      subscriptions.map(async (subscription) => {
        const result = await this.push!.send(subscription, {
          title: record.title,
          body: record.body ?? "",
          url: record.url,
          tag: record.id,
        });
        if (result === "gone") await this.repo.removeSubscription(subscription.endpoint);
        else if (result === "ok") await this.repo.touchSubscription(subscription.id);
      }),
    );
  }
}
