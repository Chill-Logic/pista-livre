import { ProviderError, ValidationError } from "@/core/shared/errors";
import type {
  WhatsAppBot,
  WhatsAppBotPatch,
  WhatsAppBridgePort,
  WhatsAppConnectionState,
  WhatsAppGroup,
  WhatsAppGroupLine,
  WhatsAppMediaFile,
  WhatsAppMemberGroup,
  WhatsAppQr,
} from "@/core/whatsapp/whatsapp-bridge.port";

const TIMEOUT_MS = 20_000;
/** A file goes up to the bridge and then to WhatsApp: more time than a text. */
const MEDIA_TIMEOUT_MS = 60_000;
const STATES: WhatsAppConnectionState[] = ["open", "connecting", "close", "none", "unknown"];

type BridgeBot = {
  name: string;
  connector: string;
  backendUrl: string | null;
  hasBackendToken: boolean;
  allowedGroupIds: string[];
  triggers: string[];
  active: boolean;
  directMessages: boolean;
  number: { phone: string | null; createdAt: string } | null;
  state?: string;
};

const toBot = (b: BridgeBot): WhatsAppBot => ({
  name: b.name,
  connector: b.connector,
  backendUrl: b.backendUrl,
  hasBackendToken: b.hasBackendToken,
  allowedGroupIds: b.allowedGroupIds ?? [],
  triggers: b.triggers ?? [],
  active: b.active,
  directMessages: b.directMessages ?? true,
  number: b.number ? { phone: b.number.phone, createdAt: b.number.createdAt } : null,
  state: STATES.includes(b.state as WhatsAppConnectionState) ? (b.state as WhatsAppConnectionState) : "unknown",
});

/** The private chat as WhatsApp named it, when it is one the bridge accepts. */
const privateChat = (chatId: string | null | undefined) =>
  chatId && /@(s\.whatsapp\.net|lid)$/.test(chatId) ? { chatId } : {};

/**
 * The bridge's per-bot API (`/bot`, Bearer = the bot's management key). The
 * address and the key come from Empresa › Integrações › WhatsApp, per call.
 */
export class HttpWhatsAppBridge implements WhatsAppBridgePort {
  constructor(
    private readonly config: () => Promise<{
      bridgeUrl: string;
      botKey: string;
      /** Cloudflare Access service token, when the bridge sits behind a tunnel. */
      accessClientId?: string;
      accessClientSecret?: string;
    } | null>,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown, timeoutMs = TIMEOUT_MS): Promise<T> {
    const cfg = await this.config();
    if (!cfg) throw new ValidationError("Configure a integração do WhatsApp (endereço da ponte e chave do bot).");
    let res: Response;
    try {
      res = await fetch(`${cfg.bridgeUrl.replace(/\/+$/, "")}/bot${path}`, {
        method,
        headers: {
          authorization: `Bearer ${cfg.botKey}`,
          "content-type": "application/json",
          ...(cfg.accessClientId && cfg.accessClientSecret
            ? { "CF-Access-Client-Id": cfg.accessClientId, "CF-Access-Client-Secret": cfg.accessClientSecret }
            : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ProviderError("A ponte do WhatsApp não respondeu. Confira o endereço e se ela está no ar.");
    }
    const data = (await res.json().catch(() => null)) as T & { message?: unknown };
    if (res.status === 401) throw new ValidationError("A ponte recusou a chave do bot. Confira a chave na integração.");
    // The bridge's own refusal (person not in the group) comes as JSON with a message.
    if (res.status === 403 && !res.redirected && typeof data?.message === "string") {
      throw new ValidationError(data.message);
    }
    if (res.status === 403 || res.redirected) {
      throw new ValidationError("O Cloudflare Access barrou a chamada. Confira o Client ID e o Secret na integração.");
    }
    if (res.status === 409) {
      throw new ValidationError(typeof data?.message === "string" ? data.message : "O bot está sem número na ponte.");
    }
    if (!res.ok) {
      // Said to the AI too: only THIS read failed (e.g. WhatsApp rate limit),
      // not the chat — it once concluded it "couldn't hear audios" (27/11).
      throw new ProviderError(
        `A leitura na ponte do WhatsApp falhou agora (${res.status}); tente de novo em instantes. Isso não afeta as mensagens e áudios desta conversa, que continuam chegando.`,
      );
    }
    return data;
  }

  async getBot(): Promise<WhatsAppBot> {
    return toBot(await this.call<BridgeBot>("GET", ""));
  }

  async updateBot(patch: WhatsAppBotPatch): Promise<WhatsAppBot> {
    await this.call<BridgeBot>("PATCH", "", patch);
    return this.getBot(); // with the connection state
  }

  qr(): Promise<WhatsAppQr> {
    return this.call<WhatsAppQr>("GET", "/qr");
  }

  groups(): Promise<WhatsAppGroup[]> {
    return this.call<WhatsAppGroup[]>("GET", "/groups");
  }

  async newNumber(logoutPrevious: boolean): Promise<WhatsAppBot> {
    await this.call<BridgeBot>("POST", "/numbers", { logoutPrevious });
    return this.getBot();
  }

  async logout(): Promise<void> {
    await this.call("POST", "/logout");
  }

  async sendMessage(chatId: string, text: string): Promise<void> {
    await this.call("POST", "/messages", { chatId, text });
  }

  async sendDirect(phone: string, text: string, chatId?: string | null): Promise<{ messageId: string | null }> {
    const data = await this.call<{ messageId?: unknown }>("POST", "/direct-messages", {
      phone,
      text,
      ...privateChat(chatId),
    });
    return { messageId: typeof data?.messageId === "string" ? data.messageId : null };
  }

  async sendDirectMedia(phone: string, file: WhatsAppMediaFile, chatId?: string | null): Promise<{ messageId: string | null }> {
    const data = await this.call<{ messageId?: unknown }>(
      "POST",
      "/direct-media",
      {
        phone,
        media: file.bytes.toString("base64"),
        fileName: file.fileName,
        mimeType: file.mimeType,
        ...(file.caption ? { caption: file.caption } : {}),
        ...privateChat(chatId),
      },
      MEDIA_TIMEOUT_MS,
    );
    return { messageId: typeof data?.messageId === "string" ? data.messageId : null };
  }

  async presence(phone: string, chatId: string | null, state: "typing" | "stopped"): Promise<void> {
    await this.call("POST", "/presence", { phone, state, ...privateChat(chatId) });
  }

  async markRead(phone: string, chatId: string | null, messageIds: string[]): Promise<void> {
    if (!messageIds.length) return;
    await this.call("POST", "/read", { phone, messageIds: messageIds.slice(-100), ...privateChat(chatId) });
  }

  memberGroups(phone: string): Promise<WhatsAppMemberGroup[]> {
    return this.call<WhatsAppMemberGroup[]>("GET", `/conversations?phone=${encodeURIComponent(phone)}`);
  }

  groupMessages(
    chatId: string,
    phone: string,
    opts: { limit?: number; author?: string; authorPhones?: string[] },
  ): Promise<WhatsAppMemberGroup & { messages: WhatsAppGroupLine[] }> {
    const q = new URLSearchParams({ phone });
    if (opts.limit) q.set("limit", String(opts.limit));
    if (opts.author) q.set("author", opts.author);
    if (opts.authorPhones?.length) q.set("authorPhones", opts.authorPhones.join(","));
    return this.call("GET", `/conversations/${encodeURIComponent(chatId)}/messages?${q}`);
  }
}
