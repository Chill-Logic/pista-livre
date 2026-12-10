export const SIGNATURE_REQUEST_STATUSES = [
  "DRAFT",
  /** Being sent to the provider right now (lock against a double send). */
  "SENDING",
  "SENT",
  "SIGNED",
  "REFUSED",
  "CANCELED",
] as const;
export type SignatureRequestStatus =
  (typeof SIGNATURE_REQUEST_STATUSES)[number];

/**
 * Papéis aceitos pelo provedor. Ordem de exibição: os de locação primeiro, que
 * são o caso do dia a dia; o resto existe para contrato com testemunha,
 * avalista, etc.
 */
export const SIGNER_ROLES = [
  "LESSEE",
  "LESSOR",
  "WITNESS",
  "GUARANTOR",
  "JOINT_DEBTOR",
  "CONTRACTOR",
  "PARTY",
  "INTERVENING",
  "SIGN",
] as const;
export type SignerRole = (typeof SIGNER_ROLES)[number];

export const SIGNER_CHANNELS = ["EMAIL", "WHATSAPP", "SMS", "NONE"] as const;
export type SignerChannel = (typeof SIGNER_CHANNELS)[number];

/**
 * De onde veio o pedido. SYSTEM = nós criamos o envelope; IMPORTED = ele já
 * existia no provedor e só amarramos. Desvincular um IMPORTED é rotina;
 * desvincular um SYSTEM deixa um envelope nosso sem dono aqui.
 */
export const SIGNATURE_REQUEST_SOURCES = ["SYSTEM", "IMPORTED"] as const;
export type SignatureRequestSource =
  (typeof SIGNATURE_REQUEST_SOURCES)[number];

export const SIGNATURE_SIGNER_STATUSES = [
  "PENDING",
  "SIGNED",
  "REFUSED",
] as const;
export type SignatureSignerStatus = (typeof SIGNATURE_SIGNER_STATUSES)[number];

/**
 * Status "vivos": enquanto está num deles, o pedido OCUPA o documento. Precisa
 * casar com o índice único parcial da migration
 * (`signature_requests_document_live_idx`) — mudar aqui sem mudar lá quebra a
 * garantia no banco.
 */
export const LIVE_SIGNATURE_STATUSES: readonly SignatureRequestStatus[] = [
  "DRAFT",
  "SENDING",
  "SENT",
];

/**
 * How long a SENDING lock is trusted. A send that crashed mid-way (process
 * restart, timeout) leaves the request in SENDING; past this age a new "Enviar"
 * may take it over (and reuses the envelope the dead attempt created).
 */
export const SENDING_LOCK_MS = 10 * 60 * 1000;

export function isLiveSignatureStatus(status: SignatureRequestStatus): boolean {
  return LIVE_SIGNATURE_STATUSES.includes(status);
}

/** Só rascunho é editável: depois de enviado, o envelope vive no provedor. */
export function isEditableSignatureStatus(
  status: SignatureRequestStatus,
): boolean {
  return status === "DRAFT";
}

export interface SignatureRequestSigner {
  id: string;
  requestId: string;
  name: string;
  /** CPF em claro no domínio (o repositório cifra no boundary). */
  documentation: string | null;
  email: string;
  phone: string | null;
  /** 1 assina primeiro; mesma ordem assina em paralelo. */
  order: number;
  role: SignerRole;
  /** Canal do convite — a autenticação segue ele (ver `authChannelFor`). */
  notify: SignerChannel;
  status: SignatureSignerStatus;
  customerId: string | null;
  userId: string | null;
  externalId: string | null;
  signedAt: Date | null;
  createdAt: Date;
}

export interface SignatureRequest {
  id: string;
  documentId: string;
  /** Other PDFs sent in the SAME envelope (e.g. the contribution term with the partner contract). */
  attachedDocumentIds: string[];
  name: string;
  status: SignatureRequestStatus;
  source: SignatureRequestSource;
  message: string | null;
  deadlineAt: Date | null;
  remindInterval: number;
  autoClose: boolean;
  provider: string | null;
  /** Id do ENVELOPE no provedor. */
  externalId: string | null;
  /** Id do DOCUMENTO dentro do envelope — é por ele que o webhook casa. */
  externalDocumentId: string | null;
  sentAt: Date | null;
  signedAt: Date | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  signers: SignatureRequestSigner[];
}

/** Um signatário como a tela manda (sem ids do banco). */
export interface SignerInput {
  name: string;
  documentation?: string | null;
  email: string;
  phone?: string | null;
  order: number;
  role: SignerRole;
  notify: SignerChannel;
  customerId?: string | null;
  userId?: string | null;
  /** Id no provedor — só vem preenchido na importação de um envelope existente. */
  externalId?: string | null;
}

/**
 * Canal de AUTENTICAÇÃO de um signatário: o mesmo do convite. Quem é avisado
 * por WhatsApp valida por WhatsApp — pedir um código de e-mail a quem recebeu
 * no WhatsApp só atrapalha. "Não avisar" cai em e-mail porque o provedor exige
 * algum requisito de autenticação para ativar o envelope.
 */
export function authChannelFor(
  notify: SignerChannel,
): Exclude<SignerChannel, "NONE"> {
  return notify === "NONE" ? "EMAIL" : notify;
}

export const MAX_DEADLINE_DAYS = 90; // limite do provedor

/** Prazo padrão de um pedido novo: um mês, editável na tela. */
export const DEFAULT_DEADLINE_DAYS = 30;

export function defaultDeadline(from: Date = new Date()): Date {
  const date = new Date(from);
  date.setDate(date.getDate() + DEFAULT_DEADLINE_DAYS);
  // Fim do dia em UTC, como as datas de calendário do projeto.
  date.setUTCHours(23, 59, 59, 0);
  return date;
}

/**
 * Frequência do lembrete automático, em dias — é "a cada N dias", não "por N
 * dias". Só estes valores existem: `remind_interval: 4` volta 422 do provedor
 * ("não está incluído na lista"), verificado no sandbox.
 */
export const REMIND_INTERVALS = [1, 2, 3, 7, 14] as const;
export type RemindInterval = (typeof REMIND_INTERVALS)[number];

export function isValidRemindInterval(value: number): value is RemindInterval {
  return (REMIND_INTERVALS as readonly number[]).includes(value);
}

/**
 * O que impede este pedido de ser enviado. Lista vazia = pronto.
 * Roda no servidor (regra) e alimenta a UI (botão desabilitado + motivo), então
 * o operador sabe o que falta ANTES de abrir o modal de confirmação.
 */
export function signatureBlockers(request: SignatureRequest): string[] {
  const blockers: string[] = [];

  if (!request.signers.length) {
    blockers.push("Adicione ao menos um signatário");
  }

  for (const signer of request.signers) {
    const who = signer.name.trim() || "Signatário sem nome";
    if (!signer.name.trim()) {
      blockers.push("Há um signatário sem nome");
    }
    if (!isValidEmail(signer.email)) {
      blockers.push(`${who}: e-mail inválido`);
    }
    // O convite por WhatsApp/SMS vai pro telefone — sem ele o signatário
    // simplesmente nunca é avisado.
    if (
      (signer.notify === "WHATSAPP" || signer.notify === "SMS") &&
      digits(signer.phone).length < 10
    ) {
      blockers.push(
        `${who}: informe o telefone para avisar por ${channelLabel(signer.notify)}`,
      );
    }
  }

  // E-mail repetido = o provedor trata como o mesmo signatário e o envelope
  // sai com menos gente do que você configurou.
  const emails = request.signers
    .map((s) => s.email.trim().toLowerCase())
    .filter(Boolean);
  if (new Set(emails).size !== emails.length) {
    blockers.push("Há signatários com o mesmo e-mail");
  }

  if (!isValidRemindInterval(request.remindInterval)) {
    blockers.push(
      `Lembrete inválido — o provedor aceita ${REMIND_INTERVALS.join(", ")} dias`,
    );
  }

  if (request.deadlineAt) {
    const limit = new Date();
    limit.setDate(limit.getDate() + MAX_DEADLINE_DAYS);
    if (request.deadlineAt.getTime() > limit.getTime()) {
      blockers.push(`O prazo não pode passar de ${MAX_DEADLINE_DAYS} dias`);
    }
    if (request.deadlineAt.getTime() < Date.now()) {
      blockers.push("O prazo já passou");
    }
  }

  return blockers;
}

function digits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function channelLabel(channel: SignerChannel): string {
  return channel === "WHATSAPP" ? "WhatsApp" : channel === "SMS" ? "SMS" : "e-mail";
}
