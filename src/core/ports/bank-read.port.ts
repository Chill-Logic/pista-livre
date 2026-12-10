/**
 * Read-through port for a bank account (balance + statement), separate from the
 * payment gateway. First adapter: Banco Inter (`extrato.read`). No mirror/ledger
 * — data is fetched live, like the Asaas read-through.
 */
/**
 * Quem está do outro lado do lançamento: o PAGADOR num crédito, o RECEBEDOR num
 * débito. Só vem quando a origem detalha (no Inter, o extrato COMPLETO) — o
 * extrato simples diz "Pix recebido" e nada mais, o que não identifica ninguém.
 */
export interface BankCounterparty {
  name: string | null;
  /** CPF/CNPJ como veio (o banco decide se mascara). */
  document: string | null;
  /** Identificador fim-a-fim do pix, quando houver. */
  endToEndId: string | null;
}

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
  /** Id da transação na origem, quando ela devolve um. */
  transactionId?: string | null;
  /** Quem pagou/recebeu, quando a origem informa. */
  counterparty?: BankCounterparty | null;
  /**
   * CPF/CNPJ dos DOIS lados como o banco informou (um deles somos nós). Serve
   * para reconhecer transferência entre as nossas contas: só é interna quando
   * pagador E recebedor são a empresa.
   */
  parties?: { payerDocument: string | null; payeeDocument: string | null } | null;
}

export interface BankReadPort {
  /**
   * Available balance now, or — with `date` (YYYY-MM-DD) — at the end of that
   * day. `total` adds what is blocked (the bank's "saldo total"). Null when
   * unavailable.
   */
  getBalance(opts?: {
    date?: string;
  }): Promise<{ available: number; total: number } | null>;
  /**
   * Statement entries in a date range (inclusive), oldest→newest as returned.
   * `warnings`: the answer is usable but degraded (e.g. the detailed statement
   * failed and the simple one came, without counterparties nor transaction
   * ids) — the screen must say so instead of looking complete.
   */
  getStatement(range: {
    start: string; // YYYY-MM-DD
    end: string; // YYYY-MM-DD
  }): Promise<{ items: BankTransaction[]; warnings?: string[] }>;
  /**
   * The bank's OFFICIAL statement as a PDF (for the accountant — reconciles with
   * the bank per account). Returns the PDF bytes.
   */
  exportStatementPdf(range: {
    start: string;
    end: string;
  }): Promise<Uint8Array>;
}
