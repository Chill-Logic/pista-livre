import type {
  StatementExport,
  StatementNote,
  StatementSourceKind,
} from "./statement.entity";

export interface StatementLineRef {
  source: StatementSourceKind;
  transactionKey: string;
  /** Snapshot da linha (auditoria) — a chave sozinha não conta o que era. */
  transactionDate: Date | null;
  amount: number | null;
  originalDescription: string | null;
  createdByUserId: string | null;
}

export interface SaveStatementNoteData extends StatementLineRef {
  note: string;
}

export interface SetStatementInternalData extends StatementLineRef {
  internal: boolean;
}

export interface CreateStatementExportData {
  source: StatementSourceKind;
  startDate: Date;
  endDate: Date;
  exportedAt: Date;
  fileName: string;
  storageKey: string;
  rowCount: number;
  size: number;
  createdByUserId: string | null;
  createdByName: string | null;
}

export interface StatementRepository {
  /** Notas de uma origem pelas chaves das linhas exibidas (uma query só). */
  notesByKeys(
    source: StatementSourceKind,
    keys: string[],
  ): Promise<StatementNote[]>;
  /**
   * Cria ou atualiza a nota da linha. Nota vazia apaga a linha — a não ser que
   * a marca de transferência interna esteja lá: ela é a outra metade do que
   * anotamos, e apagar o texto não pode desclassificar o lançamento.
   */
  saveNote(data: SaveStatementNoteData): Promise<void>;
  /** Marca/desmarca a linha como transferência entre as nossas contas. */
  setInternal(data: SetStatementInternalData): Promise<void>;
  /** Exportações já feitas, mais recentes primeiro. */
  listExports(limit: number): Promise<StatementExport[]>;
  findExportById(id: string): Promise<StatementExport | null>;
  createExport(data: CreateStatementExportData): Promise<StatementExport>;
  deleteExport(id: string): Promise<void>;
}
