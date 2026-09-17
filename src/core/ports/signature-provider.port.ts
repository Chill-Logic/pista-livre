/** Papel do signatário na qualificação (Clicksign: `role`). */
export const SIGNER_ROLES = ["sign", "party", "contractor"] as const;
export type SignerRole = (typeof SIGNER_ROLES)[number];

/** Canal pelo qual o provedor convida o signatário a assinar. */
export const SIGNER_NOTIFY_CHANNELS = ["email", "whatsapp", "sms", "none"] as const;
export type SignerNotifyChannel = (typeof SIGNER_NOTIFY_CHANNELS)[number];

export interface SignatureSigner {
  name: string;
  email: string;
  /** CPF. O provedor usa na qualificação do signatário. */
  documentation?: string | null;
  /** Só dígitos (DDD + número) — obrigatório p/ convite por WhatsApp/SMS. */
  phone?: string | null;
  /**
   * Ordem de assinatura: 1 assina primeiro, 2 só é convidado depois, e assim
   * por diante. Mesma ordem = assinam em paralelo.
   */
  order: number;
  role: SignerRole;
  /** Como o provedor avisa este signatário. */
  notify: SignerNotifyChannel;
}

export interface SendForSignatureInput {
  documentName: string;
  pdf: Buffer;
  signers: SignatureSigner[];
  /**
   * Devolvido pelo provedor nos webhooks. Guardamos o nosso `contractId` aqui:
   * é o elo que dispensa casar id do provedor (o webhook fala do DOCUMENTO
   * dentro do envelope, enquanto o `externalId` que guardamos é o do ENVELOPE).
   */
  metadata?: Record<string, string>;
  /** Mensagem exibida ao signatário no convite. */
  message?: string;
}

export interface SendForSignatureResult {
  /** Id do envelope no provedor — é por ele que notificamos/cancelamos. */
  externalId: string;
  /**
   * URL pública de assinatura, quando o provedor expõe uma. A Clicksign v3
   * NÃO expõe (só o widget embedded, pago), então hoje vem sempre undefined —
   * o convite é entregue pelo próprio provedor.
   */
  signUrl?: string;
}

/** O que um evento de assinatura significa para o nosso contrato. */
export type SignatureOutcome = "signed" | "refused" | "canceled" | "other";

/**
 * Normalised view of a signature-provider webhook.
 */
export interface SignatureWebhookEvent {
  eventId: string;
  eventType: string;
  /** Chave do documento no provedor (o webhook fala em documento, não envelope). */
  externalDocumentId: string;
  signed: boolean;
  outcome: SignatureOutcome;
  /** `metadata` que mandamos no upload — carrega o nosso contractId. */
  metadata: Record<string, unknown>;
}

/** Um envelope do provedor, para vincular retroativamente a uma locação. */
export interface RemoteEnvelope {
  externalId: string;
  name: string;
  status: string;
  createdAt: Date | null;
}

export interface ListEnvelopesInput {
  /** Status do provedor (draft/running/closed/canceled). */
  status?: string;
  /** Busca por nome. */
  name?: string;
  page?: number;
  pageSize?: number;
}

export interface ListEnvelopesResult {
  items: RemoteEnvelope[];
  hasMore: boolean;
}

/**
 * Outbound port for an e-signature provider (Clicksign today).
 */
export interface SignatureProvider {
  send(input: SendForSignatureInput): Promise<SendForSignatureResult>;
  parseWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<SignatureWebhookEvent>;
  /** Reenvia o convite de assinatura (e-mail) a um signatário. */
  notifySigner(envelopeId: string, signerId: string): Promise<void>;
}

/**
 * Leitura read-through do provedor (espelha `PaymentReadPort`): nada disso é
 * persistido — serve p/ listar envelopes e vincular um já existente.
 */
export interface SignatureReadPort {
  listEnvelopes(input: ListEnvelopesInput): Promise<ListEnvelopesResult>;
  listSigners(
    envelopeId: string,
  ): Promise<{ id: string; name: string; email: string | null }[]>;
}
