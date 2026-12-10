import type {
  NotificationPreference,
  NotificationRecord,
  NotificationStaffMember,
  PushSubscriptionInput,
  PushSubscriptionRecord,
} from "./notification.entity";

export interface NotificationRepository {
  /** Active staff (the bell is the management's for now). */
  staff(): Promise<NotificationStaffMember[]>;

  /** role → type → allowed (only the rows the admin saved). */
  roleSettings(): Promise<Map<string, Map<string, boolean>>>;
  setRoleSettings(role: string, allowed: Record<string, boolean>): Promise<void>;

  /** A person's saved choices (types without a row = on). */
  userSettings(userId: string): Promise<Map<string, NotificationPreference>>;
  /** Everyone's choice for one type (userId → choice). */
  settingsForType(type: string): Promise<Map<string, NotificationPreference>>;
  setUserSettings(userId: string, settings: Record<string, NotificationPreference>): Promise<void>;

  /**
   * Creates it unless the person already has one with the same dedup key —
   * or with one of `dedupAliases` (older keys of the same event) — then null.
   */
  create(input: {
    userId: string;
    type: string;
    title: string;
    body: string | null;
    url: string | null;
    dedupKey: string | null;
    dedupAliases?: string[];
  }): Promise<NotificationRecord | null>;
  list(userId: string, limit: number, before: Date | null): Promise<NotificationRecord[]>;
  unreadCount(userId: string): Promise<number>;
  /** No ids = all of the person's. */
  markRead(userId: string, ids: string[] | null): Promise<void>;

  subscriptions(userId: string): Promise<PushSubscriptionRecord[]>;
  saveSubscription(userId: string, input: PushSubscriptionInput): Promise<void>;
  removeSubscription(endpoint: string): Promise<void>;
  touchSubscription(id: string): Promise<void>;

  digestHour(): Promise<number>;
  setDigestHour(hour: number): Promise<void>;
  /** Claims today's digest: true only for the first caller of the day. */
  claimDigest(day: string): Promise<boolean>;
}
