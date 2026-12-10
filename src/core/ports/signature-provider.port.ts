/**
 * Papel do signatário na qualificação (Clicksign: `role`).
 *
 * Lista obtida sondando o sandbox (2026-09-18) — a doc só cita três. Note que
 * `contratado` NÃO existe: role fora desta lista volta 422. O domínio usa hoje
 * só `lessor`/`lessee`; os demais ficam aqui porque são o contrato do provedor.
 */
export const SIGNER_ROLES = [
  "sign",
  "party",
  "contractor",
  "witness",
  "intervening",
  "guarantor",
  "lessor",
  "lessee",
  "joint_debtor",
] as const;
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
  /**
   * Como o signatário é autenticado. É uma escolha PRÓPRIA, não derivada do
   * canal do convite: dá para convidar por WhatsApp e validar por e-mail. Não
   * aceita "none" — sem requisito de autenticação o envelope não ativa.
   */
  auth: Exclude<SignerNotifyChannel, "none">;
}

export interface SendForSignatureInput {
  documentName: string;
  pdf: Buffer;
  /**
   * Other documents in the SAME envelope (e.g. the contribution term with the
   * partner contract): every signer signs all of them in one flow.
   */
  attachments?: { name: string; pdf: Buffer }[];
  signers: SignatureSigner[];
  /**
   * Devolvido pelo provedor nos webhooks. Guardamos o nosso `contractId` aqui:
   * é o elo que dispensa casar id do provedor (o webhook fala do DOCUMENTO
   * dentro do envelope, enquanto o `externalId` que guardamos é o do ENVELOPE).
   */
  metadata?: Record<string, string>;
  /** Mensagem exibida ao signatário no convite. */
  message?: string;
  /** Prazo final para assinar. */
  deadlineAt?: Date;
  /** Frequência do lembrete automático, em dias ("a cada N dias"). */
  remindInterval?: number;
  /** Finalizar o documento sozinho após a última assinatura. */
  autoClose?: boolean;
  /**
   * Envelope left behind by an earlier attempt that died half-way. The
   * provider checks it BEFORE creating another one: an envelope that already
   * went out is recovered (never duplicated); a half-built one is discarded.
   */
  existingEnvelopeId?: string;
  /**
   * Called as soon as the envelope exists at the provider — before documents,
   * signers and activation — so the caller can persist its id and a retry
   * finds it through `existingEnvelopeId`.
   */
  onEnvelopeCreated?: (envelopeId: string) => Promise<void>;
}

export interface SendForSignatureResult {
  /** Id do envelope no provedor — é por ele que notificamos/cancelamos. */
  externalId: string;
  /**
   * Id do DOCUMENTO criado dentro do envelope. O webhook se identifica por ele
   * (fala de documento, não de envelope), então guardar é o que permite casar
   * evento↔pedido sem depender do `metadata`.
   */
  documentExternalId: string;
  /**
   * Ids dos signatários no provedor, NA MESMA ORDEM da entrada. É o que permite
   * casar o evento `sign` (que identifica o signatário pela chave dele) com a
   * nossa linha — sem isso só dá para saber que o documento fechou, não quem
   * assinou.
   */
  signerExternalIds: string[];
  /**
   * URL pública de assinatura, quando o provedor expõe uma. A Clicksign v3
   * NÃO expõe (só o widget embedded, pago), então hoje vem sempre undefined —
   * o convite é entregue pelo próprio provedor.
   */
  signUrl?: string;
}

/**
 * O que um evento de assinatura significa para o nosso pedido.
 *
 * `expired` é o caso torto do provedor: no `deadline`, "se o documento contiver
 * ao menos uma assinatura ele é finalizado; caso contrário é cancelado". O
 * adapter não tem como saber qual dos dois — quem desempata é o domínio, pelos
 * signatários que já assinaram.
 */
export type SignatureOutcome =
  | "signed"
  | "refused"
  | "canceled"
  | "expired"
  | "other";

/**
 * Normalised view of a signature-provider webhook.
 */
export interface SignatureWebhookEvent {
  eventId: string;
  eventType: string;
  /** Chave do documento no provedor (o webhook fala em documento, não envelope). */
  externalDocumentId: string;
  /** Chave do signatário, quando o evento é sobre um (assinou/recusou). */
  signerExternalId: string | null;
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
  /**
   * Tenta encerrar o envelope no provedor. `removed: false` significa que o
   * provedor NÃO permite removê-lo (na Clicksign v3, envelope em andamento não
   * tem endpoint de cancelamento) — quem decide o que fazer é o domínio.
   */
  cancelEnvelope(envelopeId: string): Promise<{ removed: boolean }>;
}

/**
 * Leitura read-through do provedor (espelha `PaymentReadPort`): nada disso é
 * persistido — serve p/ listar envelopes e vincular um já existente.
 */
export interface SignatureReadPort {
  listEnvelopes(input: ListEnvelopesInput): Promise<ListEnvelopesResult>;
  /** Um envelope pelo id — usado no vínculo retroativo p/ reler o status na
   *  fonte, em vez de confiar no que a tela mandou. */
  getEnvelope(externalId: string): Promise<RemoteEnvelope | null>;
  listSigners(
    envelopeId: string,
  ): Promise<{ id: string; name: string; email: string | null }[]>;
  /**
   * Documentos de um envelope. Um envelope pode ter N — daí o vínculo
   * retroativo precisar mapear documento a documento, não envelope a PDF.
   */
  listDocuments(
    envelopeId: string,
  ): Promise<{ id: string; filename: string; status: string }[]>;
}
