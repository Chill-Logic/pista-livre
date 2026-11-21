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

export interface GroupNoticeStore {
  groupSettings(): Promise<GroupNoticeSettings>;
  saveGroupSettings(settings: GroupNoticeSettings): Promise<void>;
  /** True only the first time for this key (the same event never goes twice). */
  claimGroupNotice(key: string): Promise<boolean>;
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
