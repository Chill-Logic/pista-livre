/**
 * Bank provider port — a bank the operation talks to directly (as opposed to
 * the payment gateway / Asaas). First use: Banco Inter, candidate to execute the
 * pix of reimbursements and to read the account statement (see roadmap).
 *
 * This first slice covers only AUTHENTICATION: acquiring the OAuth token over
 * mTLS and reporting the connection status back to staff. Pix/extrato methods
 * land on this port as the next slices, keeping the domain unaware of Inter's
 * HTTP shapes (DIP) and letting the executor be swapped (Inter ↔ another bank)
 * behind the same interface.
 */
export interface BankConnectionInfo {
  /** Scopes actually granted by the provider for the issued token. */
  scopes: string[];
  /** Token lifetime in seconds (Inter: ~3600). */
  expiresIn: number;
  tokenType: string;
}

export interface BankProvider {
  /**
   * Acquire (or reuse a cached) access token and report the granted scopes and
   * lifetime. Throws a domain error (ValidationError/ProviderError — never a 401, which would end the user session) when the
   * provider rejects the credentials or is not configured.
   */
  testConnection(): Promise<BankConnectionInfo>;

  /**
   * Extract the transfer ids referenced by an inbound webhook payload. The
   * status is NOT taken from the payload — the caller re-reads each transfer's
   * authoritative status (read-back), so a spoofed webhook can't lie. Never
   * throws; a malformed body yields an empty list.
   */
  parseTransferWebhook(rawBody: string): Promise<{ transferIds: string[] }>;

  /**
   * Register the callback URL the bank will POST transfer/pix events to. The URL
   * must be publicly reachable (prod). Throws a domain error on failure.
   */
  registerTransferWebhook(callbackUrl: string): Promise<{ url: string }>;

  /** The callback URL currently registered at the bank (null when none). */
  getRegisteredWebhook(): Promise<{ url: string | null }>;

  /**
   * Register the callback for pix RECEIVED (Pix API, per receiving key). Returns
   * `{url:null}` when no receiving key is configured (skipped, not an error).
   */
  registerPixInWebhook(callbackUrl: string): Promise<{ url: string | null }>;

  /**
   * The pix-RECEIVED callback registered at the bank for the receiving key.
   * `hasKey: false` = no receiving key configured (nothing to ask).
   */
  getPixInWebhook(): Promise<{ url: string | null; hasKey: boolean }>;

  /**
   * Extract how many pix were received from an inbound pix-recebimento callback,
   * with their endToEndIds (to know when each shows up in the statement).
   * Never throws; a malformed body yields 0 and no ids.
   */
  parsePixReceivedWebhook(rawBody: string): Promise<{ received: number; endToEndIds: string[] }>;
}
