export interface SendForSignatureInput {
  documentName: string;
  pdf: Buffer;
  signers: { name: string; email: string }[];
}

export interface SendForSignatureResult {
  externalId: string;
  signUrl?: string;
}

/**
 * Normalised view of a signature-provider webhook.
 */
export interface SignatureWebhookEvent {
  eventId: string;
  eventType: string;
  externalDocumentId: string;
  signed: boolean;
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
}
