/** Uma coluna da planilha. `money` liga o formato de moeda na célula. */
export interface SpreadsheetColumn {
  header: string;
  width: number;
  money?: boolean;
}

export type SpreadsheetCell = string | number | null;

export interface SpreadsheetSheet {
  name: string;
  columns: SpreadsheetColumn[];
  rows: SpreadsheetCell[][];
  /**
   * Linhas de fechamento (totais), escritas depois de uma linha em branco e
   * destacadas pelo adapter. Ficam separadas de `rows` de propósito: não são
   * lançamentos do banco, e quem filtra a planilha não pode confundir as duas
   * coisas.
   */
  footerRows?: SpreadsheetCell[][];
}

/**
 * Outbound port para gerar planilhas. O domínio monta a tabela (colunas +
 * linhas) e não sabe que do outro lado existe ExcelJS — trocar a biblioteca,
 * ou gerar em outro formato, é trocar o adapter.
 */
export interface SpreadsheetWriter {
  write(sheets: SpreadsheetSheet[]): Promise<Buffer>;
}
