import ExcelJS from "exceljs";
import type {
  SpreadsheetSheet,
  SpreadsheetWriter,
} from "@/core/ports/spreadsheet.port";

/** Nome de aba do Excel: sem os caracteres proibidos e no limite de 31 chars. */
function sheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, "-").slice(0, 31) || "Planilha";
}

/** Letra da coluna (A..Z, AA..) para montar o intervalo do autofiltro. */
function columnLetter(index: number): string {
  let n = index + 1;
  let letter = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    letter = String.fromCharCode(65 + rest) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

/**
 * Adapter de planilha com ExcelJS. Formato de moeda em R$ nas colunas de valor
 * e autofiltro no cabeçalho — a planilha chega pronta para o contador filtrar.
 */
export class ExcelJsSpreadsheet implements SpreadsheetWriter {
  async write(sheets: SpreadsheetSheet[]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = "Pista Livre";
    wb.created = new Date();

    for (const sheet of sheets) {
      const ws = wb.addWorksheet(sheetName(sheet.name));
      ws.columns = sheet.columns.map((c) => ({
        header: c.header,
        key: c.header,
        width: c.width,
        style: c.money ? { numFmt: "R$ #,##0.00" } : {},
      }));
      ws.getRow(1).font = { bold: true };
      ws.views = [{ state: "frozen", ySplit: 1 }];
      for (const row of sheet.rows) ws.addRow(row);
      if (sheet.columns.length > 0) {
        const last = columnLetter(sheet.columns.length - 1);
        // O autofiltro cobre só os lançamentos: incluir o fechamento faria o
        // total sumir (ou somar errado) assim que alguém filtrasse a planilha.
        ws.autoFilter = { from: "A1", to: `${last}1` };
      }
      // Fechamento: uma linha em branco separando, e o total em negrito com
      // borda em cima — no papel e na tela ele tem que saltar aos olhos.
      if (sheet.footerRows?.length) {
        ws.addRow([]);
        sheet.footerRows.forEach((row, index) => {
          const added = ws.addRow(row);
          added.font = { bold: true };
          if (index > 0) return; // a borda fecha o bloco uma vez, no topo
          for (let col = 1; col <= sheet.columns.length; col++) {
            added.getCell(col).border = { top: { style: "thin" } };
          }
        });
      }
    }

    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
