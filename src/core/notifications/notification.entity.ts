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
    type: "payment.received",
    group: "Dinheiro",
    title: "Pagamento recebido",
    description: "Uma cobrança foi paga: pelo Asaas (pix, boleto, cartão) ou com baixa no sistema.",
  },
  {
    type: "payment.created",
    group: "Dinheiro",
    title: "Cobrança emitida",
    description: "Saiu uma cobrança nova, avulsa ou pela cobrança automática.",
  },
  {
    type: "payment.overdue",
    group: "Dinheiro",
    title: "Cobrança em atraso",
    description: "Uma cobrança chegou a 1, 3, 7 ou 15 dias de atraso sem pagamento.",
  },
  {
    type: "bank.credit",
    group: "Dinheiro",
    title: "Transação recebida",
    description: "Entrou dinheiro no Inter (pix ou transferência): quem mandou e o valor. Informativo; conciliar é no Financeiro.",
  },
  {
    type: "bank.debit",
    group: "Dinheiro",
    title: "Transação enviada",
    description: "Saiu dinheiro do Inter (pix, boleto ou transferência): para quem e o valor. Informativo.",
  },
  {
    type: "payment.due_soon",
    group: "Dinheiro",
    title: "Cobrança vence em breve",
    description: "Faltam poucos dias para vencer uma cobrança de aluguel (a antecedência do mensal e do semanal se escolhe nos avisos do WhatsApp).",
  },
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
    type: "invoice.updated",
    group: "Dinheiro",
    title: "Nota fiscal",
    description: "Uma nota fiscal foi autorizada, cancelada ou deu erro.",
  },
  {
    type: "rental.created",
    group: "Operação",
    title: "Locação nova",
    description: "Uma locação foi cadastrada.",
  },
  {
    type: "rental.status",
    group: "Operação",
    title: "Locação mudou de situação",
    description: "Uma locação foi ativada, encerrada, cancelada ou mudou de etapa.",
  },
  {
    type: "rental.ending",
    group: "Operação",
    title: "Contrato perto do fim",
    description: "Faltam 7 dias para acabar o contrato de uma locação ativa, e no dia seguinte ao fim, se ninguém encerrou nem estendeu (a cobrança automática para no fim).",
  },
  {
    type: "vehicle.status",
    group: "Operação",
    title: "Veículo mudou de situação",
    description: "Um veículo ficou disponível, alugado, reservado, em manutenção ou inativo.",
  },
  {
    type: "customer.created",
    group: "Operação",
    title: "Cliente novo",
    description: "Um cliente foi cadastrado (pela equipe, questionário ou pré-cadastro).",
  },
  {
    type: "signature.sent",
    group: "Operação",
    title: "Enviado para assinatura",
    description: "Um contrato ou documento foi enviado para assinatura no Clicksign.",
  },
  {
    type: "contract.signed",
    group: "Operação",
    title: "Documento assinado",
    description: "Todos assinaram um documento enviado para assinatura.",
  },
  {
    type: "signature.canceled",
    group: "Operação",
    title: "Assinatura cancelada ou recusada",
    description: "Um envio para assinatura foi cancelado ou alguém recusou assinar.",
  },
  {
    type: "maintenance.requested",
    group: "Operação",
    title: "Pedido de manutenção",
    description: "Alguém registrou que um veículo precisa de manutenção: o cliente pelo portal, a equipe ou o Livrinho (quem registrou não é avisado).",
  },
  {
    type: "reimbursement.requested",
    group: "Operação",
    title: "Reembolso pedido",
    description: "Um cliente pediu reembolso pelo portal.",
  },
  {
    type: "reimbursement.updated",
    group: "Operação",
    title: "Reembolso respondido",
    description: "Um reembolso foi recusado, aprovado, pago ou falhou.",
  },
  {
    type: "support.requested",
    group: "Operação",
    title: "Atendimento solicitado",
    description: "Um cliente pediu para falar com a equipe no WhatsApp do Livrinho (ou escreveu um número sem cadastro).",
  },
  {
    type: "support.assumed",
    group: "Operação",
    title: "Atendimento assumido",
    description: "Alguém da equipe assumiu um atendimento do WhatsApp, pela tela Atendimento ou pelo celular do Livrinho.",
  },
  {
    type: "support.closed",
    group: "Operação",
    title: "Atendimento encerrado",
    description: "Alguém da equipe encerrou um atendimento do WhatsApp.",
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
  /**
   * Older keys of the SAME event (e.g. a bank line told under its old
   * composite key before it got a stable one): already told under any of
   * them = not told again, on the bell and in the group.
   */
  dedupAliases?: string[];
  /** Only these people (still filtered by the two layers). */
  userIds?: string[];
  /** Never these (e.g. who did it: no need to tell them what they just did). */
  exceptUserIds?: string[];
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
