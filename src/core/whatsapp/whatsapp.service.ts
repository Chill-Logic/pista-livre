import type { OAuthService } from "../oauth/oauth.service";
import { ValidationError } from "../shared/errors";
import type { WhatsAppBot, WhatsAppBridgePort, WhatsAppGroup, WhatsAppGroupLine, WhatsAppMediaFile, WhatsAppMemberGroup, WhatsAppQr } from "./whatsapp-bridge.port";
import { pickGroups } from "./group-pick";

/** The integration's stored config (Empresa › Integrações › WhatsApp). */
export interface WhatsAppConfig {
  bridgeUrl: string;
  botKey: string;
  /** Where the bridge reaches this system; empty = APP_URL. */
  backendUrl: string;
  /** The service app the bridge calls us as (set by `connect`). */
  serviceClientId: string;
}

export interface WhatsAppConfigStore {
  /** null = the integration was never filled in. */
  get(): Promise<WhatsAppConfig | null>;
  setServiceClientId(id: string): Promise<void>;
}

export interface WhatsAppStatus {
  /** Bridge address and bot key filled in. */
  configured: boolean;
  /** The bridge has a token of ours and calls this system. */
  linked: boolean;
  bot: WhatsAppBot | null;
}

export const SERVICE_APP_NAME = "Bot do WhatsApp";

/**
 * How long the bridge's previous token keeps working after a reconnect, if the
 * bridge never signs with the new one (it is revoked as soon as it does).
 */
export const BRIDGE_ROTATION_GRACE_MS = 24 * 60 * 60 * 1000;

const TRIGGER_MAX = 40;
const TRIGGERS_MAX = 10;

/**
 * Integrações › WhatsApp: the Livrinho in a WhatsApp group, managed from here.
 * Connecting creates (or reuses) the service app, issues its token and hands it
 * straight to the bridge, server to server — nobody sees or pastes it.
 */
export class WhatsAppService {
  constructor(
    private readonly bridge: WhatsAppBridgePort,
    private readonly config: WhatsAppConfigStore,
    private readonly oauth: Pick<OAuthService, "createServiceClient" | "rotateServiceSecret">,
    private readonly defaultBackendUrl: string,
  ) {}

  async status(): Promise<WhatsAppStatus> {
    const cfg = await this.config.get();
    if (!cfg) return { configured: false, linked: false, bot: null };
    const bot = await this.bridge.getBot();
    const linked = Boolean(cfg.serviceClientId) && bot.hasBackendToken && bot.backendUrl === this.backendUrl(cfg);
    return { configured: true, linked, bot };
  }

  /**
   * Links the bridge to this system: a fresh token for the service app (created
   * on the first time) goes to the bridge with our address. The previous token
   * keeps working until the bridge signs a request with the new one (then it
   * is revoked) or for BRIDGE_ROTATION_GRACE_MS — if handing it over fails
   * halfway, the bot is not locked out. A leaked token is cut at once from
   * Aplicativos (rotate without grace).
   */
  async connect(): Promise<WhatsAppStatus> {
    const cfg = await this.required();
    let token: string | null = null;
    if (cfg.serviceClientId) {
      token = await this.oauth.rotateServiceSecret(cfg.serviceClientId, BRIDGE_ROTATION_GRACE_MS).catch((e: unknown) => {
        if ((e as { code?: string })?.code === "NOT_FOUND") return null; // removed: create a new one
        throw e;
      });
    }
    if (!token) {
      const created = await this.oauth.createServiceClient(SERVICE_APP_NAME);
      await this.config.setServiceClientId(created.client.id);
      token = created.token;
    }
    await this.bridge.updateBot({ backendUrl: this.backendUrl(cfg), backendToken: token });
    return this.status();
  }

  /** Where the bot answers, its triggers, private chats and on/off. */
  async updateSettings(input: {
    allowedGroupIds?: unknown;
    triggers?: unknown;
    active?: unknown;
    directMessages?: unknown;
  }): Promise<WhatsAppBot> {
    await this.required();
    const patch: { allowedGroupIds?: string[]; triggers?: string[]; active?: boolean; directMessages?: boolean } = {};
    if (input.allowedGroupIds !== undefined) {
      if (!Array.isArray(input.allowedGroupIds) || input.allowedGroupIds.some((g) => typeof g !== "string" || !g.endsWith("@g.us"))) {
        throw new ValidationError("Grupos inválidos");
      }
      patch.allowedGroupIds = [...new Set(input.allowedGroupIds as string[])];
    }
    if (input.triggers !== undefined) {
      if (!Array.isArray(input.triggers) || input.triggers.some((t) => typeof t !== "string")) {
        throw new ValidationError("Gatilhos inválidos", { triggers: "Gatilhos inválidos" });
      }
      const triggers = [...new Set((input.triggers as string[]).map((t) => t.trim()).filter(Boolean))];
      if (triggers.some((t) => t.length > TRIGGER_MAX)) {
        throw new ValidationError(`Cada gatilho tem até ${TRIGGER_MAX} caracteres`, { triggers: "Gatilho grande demais" });
      }
      if (triggers.length > TRIGGERS_MAX) {
        throw new ValidationError(`Até ${TRIGGERS_MAX} gatilhos`, { triggers: "Gatilhos demais" });
      }
      patch.triggers = triggers;
    }
    if (input.active !== undefined) patch.active = input.active === true;
    if (input.directMessages !== undefined) patch.directMessages = input.directMessages === true;
    return this.bridge.updateBot(patch);
  }

  async qr(): Promise<WhatsAppQr> {
    await this.required();
    return this.bridge.qr();
  }

  async groups(): Promise<WhatsAppGroup[]> {
    await this.required();
    return this.bridge.groups();
  }

  /** A system notice to a group (the bridge checks the bot is in it). */
  async sendToGroup(chatId: string, text: string): Promise<void> {
    await this.required();
    await this.bridge.sendMessage(chatId, text);
  }

  /** A private message to a customer (the support screen): through the bot's number. */
  async sendDirect(phone: string, text: string, chatId?: string | null): Promise<{ messageId: string | null }> {
    await this.required();
    return this.bridge.sendDirect(phone.replace(/\D/g, ""), text, chatId);
  }

  /** A file (receipt, statement PDF) in private, through the bot's number. */
  async sendDirectMedia(phone: string, file: WhatsAppMediaFile, chatId?: string | null): Promise<{ messageId: string | null }> {
    await this.required();
    return this.bridge.sendDirectMedia(phone.replace(/\D/g, ""), file, chatId);
  }

  /** "digitando…" to a customer while someone of the team writes (the support screen). */
  async presence(phone: string, chatId: string | null, state: "typing" | "stopped"): Promise<void> {
    await this.required();
    await this.bridge.presence(phone.replace(/\D/g, ""), chatId, state);
  }

  /** Blue ticks on the customer's messages someone of the team opened (the support screen). */
  async markRead(phone: string, chatId: string | null, messageIds: string[]): Promise<void> {
    if (!messageIds.length) return;
    await this.required();
    await this.bridge.markRead(phone.replace(/\D/g, ""), chatId, messageIds);
  }

  /**
   * What was said in the bot's groups, for someone of the team who is in them
   * ("o que o Leo disse nos últimos áudios?"). The bridge checks membership
   * against WhatsApp itself; the phone is the person's own, from the system.
   */
  async conversation(
    phone: string,
    opts: { group?: string; author?: string; authorPhones?: string[]; limit?: number },
  ): Promise<{ groups: WhatsAppMemberGroup[]; read: (WhatsAppMemberGroup & { messages: WhatsAppGroupLine[] })[] }> {
    await this.required();
    const groups = await this.bridge.memberGroups(phone);
    const chosen = pickGroups(groups, opts.group);
    const read = await Promise.all(
      chosen.map((g) =>
        this.bridge.groupMessages(g.id, phone, { limit: opts.limit, author: opts.author, authorPhones: opts.authorPhones }),
      ),
    );
    return { groups, read };
  }

  async newNumber(logoutPrevious: boolean): Promise<WhatsAppBot> {
    await this.required();
    return this.bridge.newNumber(logoutPrevious);
  }

  async logout(): Promise<void> {
    await this.required();
    await this.bridge.logout();
  }

  private backendUrl(cfg: WhatsAppConfig): string {
    return (cfg.backendUrl || this.defaultBackendUrl).replace(/\/+$/, "");
  }

  private async required(): Promise<WhatsAppConfig> {
    const cfg = await this.config.get();
    if (!cfg) throw new ValidationError("Preencha a integração do WhatsApp (endereço da ponte e chave do bot) em Configurações › Empresa › Integrações.");
    return cfg;
  }
}
