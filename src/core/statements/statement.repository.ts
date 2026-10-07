import type {
  StatementExport,
  StatementNote,
  StatementSourceKind,
} from "./statement.entity";

export interface SaveStatementNoteData {
  source: StatementSourceKind;
  transactionKey: string;
  note: string;
  /** Snapshot da linha (auditoria) — a chave sozinha não conta o que era. */
  transactionDate: Date | null;
  amount: number | null;
  originalDescription: string | null;
  createdByUserId: string | null;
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
  /** Cria ou atualiza a nota da linha; nota vazia apaga (não guarda string vazia). */
  saveNote(data: SaveStatementNoteData): Promise<void>;
  /** Exportações já feitas, mais recentes primeiro. */
  listExports(limit: number): Promise<StatementExport[]>;
  findExportById(id: string): Promise<StatementExport | null>;
  createExport(data: CreateStatementExportData): Promise<StatementExport>;
  deleteExport(id: string): Promise<void>;
}
