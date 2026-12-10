import type {
  StatementExport,
  StatementNote,
  StatementSourceKind,
} from "./statement.entity";

export interface StatementLineRef {
  source: StatementSourceKind;
  transactionKey: string;
  /**
   * A chave composta antiga da linha, quando `transactionKey` é a estável. Uma
   * nota gravada sob ela é passada para a chave nova (guardando a antiga) antes
   * da escrita — senão ficariam duas notas para a mesma linha.
   */
  legacyKey: string | null;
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

/** Uma descrição nossa já gravada, com o que o banco dizia da linha. */
export interface DescribedNote {
  source: StatementSourceKind;
  note: string;
  transactionDate: string | null;
  amount: number | null;
  originalDescription: string | null;
}

/** A marcação automática de transferência interna, gravada na primeira leitura. */
export interface MarkAutoInternalData {
  source: StatementSourceKind;
  /** Notas que já existem (sem classificação): ganham `internal = true`. */
  noteIds: string[];
  /** Linhas sem nota nenhuma: nasce a nota só com a marca. */
  create: StatementLineRef[];
}

export interface StatementRepository {
  /**
   * Notas de uma origem pelas chaves das linhas exibidas (uma query só) —
   * casando tanto `transactionKey` quanto `legacyKey`.
   */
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
  /**
   * Grava a marca automática (`internal = true`, `internalAuto`) — só onde
   * ninguém classificou ainda (`internal` null); a decisão de uma pessoa nunca
   * é sobrescrita.
   */
  markAutoInternal(data: MarkAutoInternalData): Promise<void>;
  /**
   * As descrições já escritas (texto não vazio), mais recentes primeiro, com o
   * snapshot da linha — o histórico de onde a IA tira o "como já descrevemos
   * isso antes".
   */
  describedNotes(limit: number): Promise<DescribedNote[]>;
  /** Exportações já feitas, mais recentes primeiro. */
  listExports(limit: number): Promise<StatementExport[]>;
  findExportById(id: string): Promise<StatementExport | null>;
  createExport(data: CreateStatementExportData): Promise<StatementExport>;
  deleteExport(id: string): Promise<void>;
}
