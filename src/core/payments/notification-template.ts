import type { NotificationUpdate } from "../ports/payment-gateway.port";

/**
 * Modelos de notificação do Asaas por PERIODICIDADE da locação (pedido do
 * dono, 2026-11-15). O Asaas guarda a configuração no CLIENTE, mas para a
 * operação ela depende de como a locação cobra: semanal avisa no dia e
 * relembra todo dia; mensal avisa 10 dias antes e relembra a cada 3; diária
 * é pix direto no banco e não recebe aviso nenhum.
 *
 * Os 8 blocos espelham a tela do Asaas (antes do vencimento, vencidas,
 * pagas), com "Para mim" (a empresa) e "Para o cliente".
 */

export const TEMPLATE_PERIODS = ["WEEKLY", "MONTHLY", "DAILY"] as const;
export type TemplatePeriod = (typeof TEMPLATE_PERIODS)[number];

export const NOTIFICATION_SLOTS = [
  "CREATED",
  "UPDATED",
  "DUE_BEFORE",
  "DUE_TODAY",
  "LINHA",
  "OVERDUE",
  "OVERDUE_REPEAT",
  "RECEIVED",
] as const;
export type NotificationSlot = (typeof NOTIFICATION_SLOTS)[number];

export interface SlotChannels {
  /** Para mim (a empresa). */
  providerEmail: boolean;
  providerSms: boolean;
  /** Para o cliente. */
  customerWhatsapp: boolean;
  customerEmail: boolean;
  customerSms: boolean;
  customerPhoneCall: boolean;
}

export interface SlotConfig extends SlotChannels {
  /** DUE_BEFORE: dias antes do vencimento; OVERDUE_REPEAT: a cada quantos dias. */
  offset: number;
}

export type NotificationTemplate = Record<NotificationSlot, SlotConfig>;

/** Os dias que o Asaas oferece em cada bloco com prazo. */
export const SLOT_OFFSETS: Partial<Record<NotificationSlot, readonly number[]>> = {
  DUE_BEFORE: [5, 10, 15, 30],
  OVERDUE_REPEAT: [1, 3, 7, 15, 30],
};

const off: SlotConfig = {
  offset: 0,
  providerEmail: false,
  providerSms: false,
  customerWhatsapp: false,
  customerEmail: false,
  customerSms: false,
  customerPhoneCall: false,
};
const all = (offset = 0): SlotConfig => ({
  offset,
  providerEmail: true,
  providerSms: true,
  customerWhatsapp: true,
  customerEmail: true,
  customerSms: true,
  customerPhoneCall: false,
});

/** Os modelos que o dono mandou em print (2026-11-15). */
export const DEFAULT_TEMPLATES: Record<TemplatePeriod, NotificationTemplate> = {
  WEEKLY: {
    CREATED: { ...off, customerEmail: true, customerSms: true },
    UPDATED: off,
    DUE_BEFORE: { ...off, offset: 5 },
    DUE_TODAY: all(),
    LINHA: off,
    OVERDUE: all(),
    OVERDUE_REPEAT: all(1),
    RECEIVED: all(),
  },
  MONTHLY: {
    CREATED: { ...all(), customerWhatsapp: false },
    UPDATED: off,
    DUE_BEFORE: all(10),
    DUE_TODAY: all(),
    LINHA: off,
    OVERDUE: all(),
    OVERDUE_REPEAT: all(3),
    RECEIVED: all(),
  },
  // Diária: pix direto no banco — nenhum aviso do Asaas.
  DAILY: {
    CREATED: off,
    UPDATED: off,
    DUE_BEFORE: { ...off, offset: 5 },
    DUE_TODAY: off,
    LINHA: off,
    OVERDUE: off,
    OVERDUE_REPEAT: { ...off, offset: 1 },
    RECEIVED: off,
  },
};

/** Que modelo vale para a periodicidade da locação (anual segue o mensal). */
export function templatePeriodFor(ratePeriod: string): TemplatePeriod {
  if (ratePeriod === "DAILY") return "DAILY";
  if (ratePeriod === "WEEKLY") return "WEEKLY";
  return "MONTHLY";
}

/** Completa um modelo salvo (bloco faltando = o padrão daquela periodicidade). */
export function normalizeTemplate(period: TemplatePeriod, raw: unknown): NotificationTemplate {
  const base = DEFAULT_TEMPLATES[period];
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, Partial<SlotConfig>>;
  const out = {} as NotificationTemplate;
  for (const slot of NOTIFICATION_SLOTS) {
    const s = src[slot] ?? {};
    const b = base[slot];
    const allowed = SLOT_OFFSETS[slot];
    const offset = Number(s.offset ?? b.offset);
    out[slot] = {
      offset: allowed ? (allowed.includes(offset) ? offset : b.offset) : 0,
      providerEmail: s.providerEmail ?? b.providerEmail,
      providerSms: s.providerSms ?? b.providerSms,
      customerWhatsapp: slot === "LINHA" ? false : (s.customerWhatsapp ?? b.customerWhatsapp),
      customerEmail: s.customerEmail ?? b.customerEmail,
      customerSms: s.customerSms ?? b.customerSms,
      customerPhoneCall:
        slot === "OVERDUE" || slot === "OVERDUE_REPEAT"
          ? (s.customerPhoneCall ?? b.customerPhoneCall)
          : false,
    };
  }
  return out;
}

/** Uma notificação do cliente como o Asaas a devolve (com os dois lados). */
export interface AsaasCustomerNotification {
  id: string;
  event: string;
  enabled: boolean;
  emailEnabledForProvider: boolean;
  smsEnabledForProvider: boolean;
  emailEnabledForCustomer: boolean;
  smsEnabledForCustomer: boolean;
  whatsappEnabledForCustomer: boolean;
  phoneCallEnabledForCustomer: boolean;
  scheduleOffset: number;
}

/**
 * Qual notificação do Asaas é cada bloco. O Asaas cria duas de aviso de
 * vencimento (uma no dia, offset 0, e outra antes) e duas de vencida (uma no
 * dia do atraso, offset 0, e a que relembra): a de offset 0 é a "do dia" e a
 * outra a "antes"/"relembrar".
 */
export function slotNotifications(
  current: readonly AsaasCustomerNotification[],
): Partial<Record<NotificationSlot, AsaasCustomerNotification>> {
  const byEvent = (e: string) => current.filter((n) => n.event === e);
  const pair = (e: string) => {
    const list = byEvent(e);
    const today = list.find((n) => n.scheduleOffset === 0) ?? list[0];
    const other = list.find((n) => n !== today);
    return { today, other };
  };
  const due = pair("PAYMENT_DUEDATE_WARNING");
  const overdue = pair("PAYMENT_OVERDUE");
  return {
    CREATED: byEvent("PAYMENT_CREATED")[0],
    UPDATED: byEvent("PAYMENT_UPDATED")[0],
    DUE_BEFORE: due.other,
    DUE_TODAY: due.today,
    LINHA: byEvent("SEND_LINHA_DIGITAVEL")[0],
    OVERDUE: overdue.today,
    OVERDUE_REPEAT: overdue.other,
    RECEIVED: byEvent("PAYMENT_RECEIVED")[0],
  };
}

/** O que está no Asaas hoje, lido como um modelo (para a ficha do cliente). */
export function templateFromAsaas(
  current: readonly AsaasCustomerNotification[],
): Partial<NotificationTemplate> {
  const slots = slotNotifications(current);
  const out: Partial<NotificationTemplate> = {};
  for (const slot of NOTIFICATION_SLOTS) {
    const n = slots[slot];
    if (!n) continue;
    const on = n.enabled;
    out[slot] = {
      offset: SLOT_OFFSETS[slot] ? n.scheduleOffset : 0,
      providerEmail: on && n.emailEnabledForProvider,
      providerSms: on && n.smsEnabledForProvider,
      customerWhatsapp: on && n.whatsappEnabledForCustomer,
      customerEmail: on && n.emailEnabledForCustomer,
      customerSms: on && n.smsEnabledForCustomer,
      customerPhoneCall: on && n.phoneCallEnabledForCustomer,
    };
  }
  return out;
}

/**
 * As atualizações que deixam o cliente igual ao modelo (PUT em lote no
 * Asaas). Bloco sem notificação correspondente no Asaas fica de fora. A
 * notificação fica ligada se ALGUM canal estiver marcado.
 */
export function templateUpdates(
  template: Partial<NotificationTemplate>,
  current: readonly AsaasCustomerNotification[],
): NotificationUpdate[] {
  const slots = slotNotifications(current);
  const updates: NotificationUpdate[] = [];
  for (const slot of NOTIFICATION_SLOTS) {
    const n = slots[slot];
    const t = template[slot];
    if (!n || !t) continue;
    const any =
      t.providerEmail ||
      t.providerSms ||
      t.customerWhatsapp ||
      t.customerEmail ||
      t.customerSms ||
      t.customerPhoneCall;
    updates.push({
      id: n.id,
      enabled: any,
      emailEnabledForProvider: t.providerEmail,
      smsEnabledForProvider: t.providerSms,
      emailEnabledForCustomer: t.customerEmail,
      smsEnabledForCustomer: t.customerSms,
      whatsappEnabledForCustomer: t.customerWhatsapp,
      phoneCallEnabledForCustomer: t.customerPhoneCall,
      // "Do dia" fica no dia; os outros levam o prazo do modelo.
      scheduleOffset:
        slot === "DUE_TODAY" || slot === "OVERDUE" ? 0 : SLOT_OFFSETS[slot] ? t.offset : n.scheduleOffset,
    });
  }
  return updates;
}

/**
 * The customer's Asaas setting already IS the template: same channels in every
 * block Asaas has, same days where the block is on (a block with every
 * channel off has no days to compare). Hides "Aplicar modelo" when there is
 * nothing to apply.
 */
export function matchesTemplate(
  current: Partial<NotificationTemplate>,
  template: NotificationTemplate,
): boolean {
  const channels: (keyof SlotChannels)[] = [
    "providerEmail",
    "providerSms",
    "customerWhatsapp",
    "customerEmail",
    "customerSms",
    "customerPhoneCall",
  ];
  for (const slot of NOTIFICATION_SLOTS) {
    const c = current[slot];
    if (!c) continue;
    const t = template[slot];
    if (channels.some((k) => c[k] !== t[k])) return false;
    const on = channels.some((k) => t[k]);
    if (on && SLOT_OFFSETS[slot] && c.offset !== t.offset) return false;
  }
  return true;
}
