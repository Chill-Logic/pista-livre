export const SIGNATURE_REQUEST_STATUSES = [
  "DRAFT",
  "SENT",
  "SIGNED",
  "REFUSED",
  "CANCELED",
] as const;
export type SignatureRequestStatus =
  (typeof SIGNATURE_REQUEST_STATUSES)[number];

export const SIGNER_ROLES = ["SIGN", "PARTY", "CONTRACTOR"] as const;
export type SignerRole = (typeof SIGNER_ROLES)[number];

export const SIGNER_CHANNELS = ["EMAIL", "WHATSAPP", "SMS", "NONE"] as const;
export type SignerChannel = (typeof SIGNER_CHANNELS)[number];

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
  "SENT",
];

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
  name: string;
  status: SignatureRequestStatus;
  message: string | null;
  deadlineAt: Date | null;
  remindInterval: number;
  autoClose: boolean;
  provider: string | null;
  externalId: string | null;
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
