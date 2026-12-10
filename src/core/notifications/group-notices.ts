import { ValidationError } from "../shared/errors";
import { NOTIFICATION_TYPES, type NotificationInput } from "./notification.entity";

/** Which notices also go to a WhatsApp group, and the "vence em breve" lead time. */
export interface GroupNoticeSettings {
  /** The group (`…@g.us`); null = no group. */
  groupId: string | null;
  /** Notification types sent there (each one picked on the screen). */
  types: string[];
  /** "Cobrança vence em breve": start this many days before, for monthly and weekly rent… */
  dueSoonMonthlyDays: number;
  dueSoonWeeklyDays: number;
  /** …and repeat every Z days until it is due (null = only once, at the start). */
  dueSoonMonthlyEvery: number | null;
  dueSoonWeeklyEvery: number | null;
}

/**
 * Does a rent charge due in `daysLeft` days get a "vence em breve" today? From
 * `start` days before, every `every` days (10 and 3 → 10, 7, 4, 1), never on
 * the due day itself (the late notices take it from there). Pure, tested.
 */
export function isDueSoonDay(daysLeft: number, start: number, every: number | null): boolean {
  if (daysLeft < 1 || daysLeft > start) return false;
  if (!every) return daysLeft === start;
  return (start - daysLeft) % every === 0;
}

export const DEFAULT_GROUP_NOTICE_SETTINGS: GroupNoticeSettings = {
  groupId: null,
  types: [],
  dueSoonMonthlyDays: 3,
  dueSoonWeeklyDays: 1,
  dueSoonMonthlyEvery: null,
  dueSoonWeeklyEvery: null,
};

/** A notice to send to the group, as kept while it goes (and after, if it fails). */
export interface GroupNoticeDraft {
  key: string;
  chatId: string;
  type: string;
  title: string;
  text: string;
  /** Older keys of the same event: one of them already there = already told. */
  aliasKeys?: string[];
}

/** A notice the group never got (the admin may send it again). */
export interface FailedGroupNotice extends GroupNoticeDraft {
  attempts: number;
  lastError: string | null;
  failedAt: Date;
}

export interface GroupNoticeStore {
  groupSettings(): Promise<GroupNoticeSettings>;
  saveGroupSettings(settings: GroupNoticeSettings): Promise<void>;
  /** Marks the event as told WITHOUT sending (first round of a new source). True only the first time. */
  claimGroupNotice(key: string): Promise<boolean>;
  /**
   * Takes the event to send now: a new one, one that failed before, or one stuck
   * "sending" for minutes (the process died mid-way). False = sent or going.
   */
  startGroupNotice(draft: GroupNoticeDraft): Promise<boolean>;
  /** How the try ended: sent, or failed with the reason (kept for the admin). */
  finishGroupNotice(key: string, result: { ok: true } | { ok: false; error: string }, attempts: number): Promise<void>;
  /** The notices that failed, newest first. */
  failedGroupNotices(limit: number): Promise<FailedGroupNotice[]>;
  /** One notice that failed (null = unknown or not failed). */
  failedGroupNotice(key: string): Promise<FailedGroupNotice | null>;
  /**
   * Notices "sending" since before `before` (the process died mid-way) become
   * FAILED with `reason`, so the admin sees them. Returns how many.
   */
  closeStuckGroupNotices(before: Date, reason: string): Promise<number>;
}

/** A notice still "sending" after this long was interrupted (a send takes seconds, with retries). */
export const STUCK_SENDING_MS = 5 * 60 * 1000;

/**
 * Why a stuck notice is closed and not sent again on its own: the message may
 * have gone out right before the process died — sending again could repeat it.
 */
export const STUCK_SENDING_REASON =
  "Envio interrompido (o servidor reiniciou no meio). Confira no grupo se a mensagem chegou antes de reenviar.";

/** Waits between tries when the bridge or the tunnel blinks (a few seconds). */
export const GROUP_RETRY_DELAYS_MS = [2_000, 5_000];

/**
 * Worth trying again? Only when the bridge did not answer or answered 5xx
 * (ProviderError) — a refused key or a missing number won't fix itself.
 */
export function isTransientSendError(error: unknown): boolean {
  // By code, not by class: names don't survive minification.
  return (error as { code?: string } | null)?.code === "PROVIDER_ERROR";
}

/** Sends a text to a WhatsApp group (the bridge). */
export type GroupSender = (chatId: string, text: string) => Promise<void>;

const DAYS_MAX = 30;

/** The settings as typed on the screen → validated (unknown types and odd days refused). */
export function parseGroupNoticeSettings(input: unknown): GroupNoticeSettings {
  const v = (input ?? {}) as Record<string, unknown>;
  const groupId = typeof v.groupId === "string" && v.groupId.trim() ? v.groupId.trim() : null;
  if (groupId && !groupId.endsWith("@g.us")) throw new ValidationError("Grupo inválido", { groupId: "Grupo inválido" });
  const known = new Set(NOTIFICATION_TYPES.map((t) => t.type));
  const types = Array.isArray(v.types) ? [...new Set(v.types.filter((t): t is string => typeof t === "string"))] : [];
  const unknown = types.filter((t) => !known.has(t));
  if (unknown.length) throw new ValidationError(`Tipo de aviso desconhecido: ${unknown.join(", ")}`);
  const days = (raw: unknown, field: string, fallback: number) => {
    if (raw === undefined || raw === null || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > DAYS_MAX) {
      throw new ValidationError(`Entre 1 e ${DAYS_MAX} dias`, { [field]: `Entre 1 e ${DAYS_MAX} dias` });
    }
    return n;
  };
  const every = (raw: unknown, field: string) =>
    raw === undefined || raw === null || raw === "" || Number(raw) === 0 ? null : days(raw, field, 1);
  return {
    groupId,
    types,
    dueSoonMonthlyDays: days(v.dueSoonMonthlyDays, "dueSoonMonthlyDays", DEFAULT_GROUP_NOTICE_SETTINGS.dueSoonMonthlyDays),
    dueSoonWeeklyDays: days(v.dueSoonWeeklyDays, "dueSoonWeeklyDays", DEFAULT_GROUP_NOTICE_SETTINGS.dueSoonWeeklyDays),
    dueSoonMonthlyEvery: every(v.dueSoonMonthlyEvery, "dueSoonMonthlyEvery"),
    dueSoonWeeklyEvery: every(v.dueSoonWeeklyEvery, "dueSoonWeeklyEvery"),
  };
}

/** The notice as a WhatsApp message: bold title, the body, and the link to the screen. */
export function groupNoticeText(input: Pick<NotificationInput, "title" | "body" | "url">, appUrl: string | null): string {
  const link = input.url && appUrl ? `${appUrl.replace(/\/+$/, "")}${input.url}` : null;
  return [`🔔 *${input.title}*`, input.body?.trim() || null, link].filter(Boolean).join("\n");
}
