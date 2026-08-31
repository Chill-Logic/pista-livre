/**
 * Read-through port for a bank account (balance + statement), separate from the
 * payment gateway. First adapter: Banco Inter (`extrato.read`). No mirror/ledger
 * — data is fetched live, like the Asaas read-through.
 */
export interface BankTransaction {
  /** Calendar date (YYYY-MM-DD) of the entry. */
  date: string | null;
  /** Provider transaction type (PIX, TED, PAGAMENTO, …). */
  type: string | null;
  /** "C" = crédito (entrada), "D" = débito (saída). */
  operation: "C" | "D" | null;
  /** Absolute value; the sign comes from `operation`. */
  amount: number;
  title: string | null;
  description: string | null;
}

export interface BankReadPort {
  /** Current available balance, or null when unavailable. */
  getBalance(): Promise<{ available: number } | null>;
  /** Statement entries in a date range (inclusive), oldest→newest as returned. */
  getStatement(range: {
    start: string; // YYYY-MM-DD
    end: string; // YYYY-MM-DD
  }): Promise<{ items: BankTransaction[] }>;
  /**
   * The bank's OFFICIAL statement as a PDF (for the accountant — reconciles with
   * the bank per account). Returns the PDF bytes.
   */
  exportStatementPdf(range: {
    start: string;
    end: string;
  }): Promise<Uint8Array>;
}
