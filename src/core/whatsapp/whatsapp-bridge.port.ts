/**
 * The WhatsApp bridge (the `whatsapp-bridge` service): it relays the group's
 * messages to our AI chat. Through this port we manage OUR bot there (the key
 * only reaches that bot): where it answers, its triggers, its number and the
 * token it uses to call us.
 */

/** "open" = paired; "connecting"/"close" = needs a QR; "none" = no number yet. */
export type WhatsAppConnectionState = "open" | "connecting" | "close" | "none" | "unknown";

export interface WhatsAppBot {
  name: string;
  connector: string;
  /** Where the bridge calls us. */
  backendUrl: string | null;
  hasBackendToken: boolean;
  allowedGroupIds: string[];
  /** Text prefixes that call the bot ("livrinho,"); @mention and reply always do. */
  triggers: string[];
  active: boolean;
  /** Answers private chats (only the team; anyone else hears "no permission"). */
  directMessages: boolean;
  number: { phone: string | null; createdAt: string } | null;
  state: WhatsAppConnectionState;
}

export interface WhatsAppGroup {
  id: string;
  subject: string;
  size: number | null;
}

export interface WhatsAppQr {
  connected: boolean;
  phone: string | null;
  /** Data URL of the QR code, while not connected. */
  qr: string | null;
}

/** A group the bot listens to, as seen by someone who is in it. */
export interface WhatsAppMemberGroup {
  id: string;
  subject: string;
}

/** One message of a group, as the bridge keeps it (7 days; voice notes transcribed). */
export interface WhatsAppGroupLine {
  author: string;
  /** Digits, when the bridge knows them (the tool shows the registered name). */
  authorPhone?: string | null;
  text: string;
  /** ISO. */
  sentAt: string;
}

/** A file sent in private (a receipt, a statement PDF). */
export interface WhatsAppMediaFile {
  fileName: string;
  mimeType: string;
  bytes: Buffer;
  caption?: string;
}

export interface WhatsAppBotPatch {
  backendUrl?: string;
  backendToken?: string;
  allowedGroupIds?: string[];
  triggers?: string[];
  active?: boolean;
  directMessages?: boolean;
}

export interface WhatsAppBridgePort {
  getBot(): Promise<WhatsAppBot>;
  updateBot(patch: WhatsAppBotPatch): Promise<WhatsAppBot>;
  qr(): Promise<WhatsAppQr>;
  groups(): Promise<WhatsAppGroup[]>;
  /** New number for the bot (ban or planned swap): everything else stays. */
  newNumber(logoutPrevious: boolean): Promise<WhatsAppBot>;
  /** Unpairs the current number. */
  logout(): Promise<void>;
  /** Sends a text to a group the bot is in (the system's notices). */
  sendMessage(chatId: string, text: string): Promise<void>;
  /** Sends a text to a person, in private (the support screen's replies) → the WhatsApp message id. */
  /** A private message to a customer (the team, from the Atendimento screen). `chatId` = the WhatsApp chat when known (may be an @lid). */
  sendDirect(phone: string, text: string, chatId?: string | null): Promise<{ messageId: string | null }>;
  /** A file (PDF/image) to a person, in private, with an optional caption → the WhatsApp message id. */
  sendDirectMedia(phone: string, file: WhatsAppMediaFile, chatId?: string | null): Promise<{ messageId: string | null }>;
  /** "digitando…" for the customer while someone of the team writes on the screen (fades ~8 s after the last `typing`). */
  presence(phone: string, chatId: string | null, state: "typing" | "stopped"): Promise<void>;
  /** The blue ticks: someone of the team saw these customer messages (WhatsApp ids). */
  markRead(phone: string, chatId: string | null, messageIds: string[]): Promise<void>;
  /** The groups the bot listens to that this phone is in (the bridge checks WhatsApp). */
  memberGroups(phone: string): Promise<WhatsAppMemberGroup[]>;
  /** A group's last messages, oldest first; refused if the phone isn't in it. */
  groupMessages(
    chatId: string,
    phone: string,
    opts: { limit?: number; author?: string; authorPhones?: string[] },
  ): Promise<WhatsAppMemberGroup & { messages: WhatsAppGroupLine[] }>;
}
