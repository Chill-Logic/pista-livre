/**
 * Notifications (bell + push). The bell is the record; push is only an extra
 * nudge on top of it, so whoever has no push loses nothing.
 *
 * Two layers decide who gets a notice: the ADMIN decides which types each
 * group (role) MAY receive; each person decides which of those they WANT
 * (everything on by default) and whether it also comes by push.
 */

export const NOTIFICATION_STAFF_ROLES = ["ADMIN", "AGENT"] as const;

/** The groups on the settings screens, in order. */
export const NOTIFICATION_GROUPS = ["Dinheiro", "Operação", "Comercial", "Resumo"] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];

export interface NotificationTypeInfo {
  type: string;
  group: NotificationGroup;
  title: string;
  /** When it fires, in the team's words (shown on the settings screens). */
  description: string;
}

/** The catalog. A type added here is allowed for every group until the admin says otherwise. */
export const NOTIFICATION_TYPES: NotificationTypeInfo[] = [
  {
    type: "reconciliation.suggestion",
    group: "Dinheiro",
    title: "Pix para conciliar",
    description: "Caiu um pix no banco e o sistema achou a cobrança que ele paga.",
  },
  {
    type: "billing.failed",
    group: "Dinheiro",
    title: "Cobrança automática falhou",
    description: "O sistema tentou emitir a cobrança do aluguel e não conseguiu.",
  },
  {
    type: "reimbursement.requested",
    group: "Operação",
    title: "Reembolso pedido",
    description: "Um cliente pediu reembolso pelo portal.",
  },
  {
    type: "contract.signed",
    group: "Operação",
    title: "Documento assinado",
    description: "Todos assinaram um documento enviado para assinatura.",
  },
  {
    type: "lead.created",
    group: "Comercial",
    title: "Lead novo",
    description: "Chegou um lead pelo site, por link de campanha ou por proposta.",
  },
  {
    type: "lead.documents",
    group: "Comercial",
    title: "Cadastro enviado",
    description: "Um lead mandou os dados e os documentos pelo questionário ou pré-cadastro.",
  },
  {
    type: "daily.digest",
    group: "Resumo",
    title: "Resumo do dia",
    description: "Um aviso só, no horário do resumo, com o que fazer no dia.",
  },
];

/** Sent by "Enviar teste": always delivered, not on the settings screens. */
export const TEST_NOTIFICATION_TYPE = "system.test";

export interface NotificationRecord {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string | null;
  url: string | null;
  readAt: Date | null;
  createdAt: Date;
}

/** What a part of the system asks to announce. */
export interface NotificationInput {
  type: string;
  title: string;
  body?: string | null;
  /** The screen that resolves it, with the area prefix (e.g. /gestao/reembolsos). */
  url?: string | null;
  /** Same key = the same person is not told twice. */
  dedupKey?: string | null;
  /** Only these people (still filtered by the two layers). */
  userIds?: string[];
}

/** A person's choice for one type. */
export interface NotificationPreference {
  enabled: boolean;
  push: boolean;
}

export interface NotificationStaffMember {
  id: string;
  name: string;
  role: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}

export interface PushSubscriptionRecord extends PushSubscriptionInput {
  id: string;
  userId: string;
}

/** The payload the service worker shows. */
export interface PushMessage {
  title: string;
  body: string;
  url: string | null;
  /** Same tag replaces the previous one on the device instead of piling up. */
  tag: string;
}
