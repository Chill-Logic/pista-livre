import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";
import type {
  PdfGenerator,
  RentalContractData,
  VehicleDatasheetData,
} from "@/core/ports/pdf-generator.port";
import { ratePeriodLabel } from "@/lib/labels";
import { formatCurrency } from "@/lib/format";

const BRAND = rgb(0.086, 0.639, 0.29);
const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.42, 0.42, 0.42);

/** PDF generation backed by pdf-lib. Pure rendering — no domain knowledge. */
export class PdfLibGenerator implements PdfGenerator {
  async vehicleDatasheet(data: VehicleDatasheetData): Promise<Buffer> {
    const { doc, page, font, bold } = await this.newDocument();
    const startY = this.header(page, bold, font, "Ficha Técnica do Veículo");

    const rows: [string, string][] = [
      ["Placa", data.plate],
      ["Tipo", data.type],
      ["Marca / Modelo", `${data.brand} ${data.model}`],
      ["Ano", String(data.year)],
      ["Categoria", data.category],
      ["Cor", data.color ?? "-"],
      ["Chassi", data.chassis],
      ["Renavam", data.renavam],
      ["Quilometragem", `${data.mileage.toLocaleString("pt-BR")} km`],
      ["Valor", `${formatCurrency(data.rate)} · ${ratePeriodLabel(data.ratePeriod)}`],
      ["Status", data.status],
    ];
    this.table(page, font, bold, rows, startY);
    this.footer(page, font);

    return this.save(doc);
  }

  async rentalContract(data: RentalContractData): Promise<Buffer> {
    const { doc, page, font, bold } = await this.newDocument();
    let y = this.header(page, bold, font, `Contrato de Locação ${data.code}`);

    const rows: [string, string][] = [
      ["Cliente", data.customerName],
      ["Documento", data.customerDocument],
      ["Veículo", `${data.vehicle} (${data.plate})`],
      ["Período", `${data.startDate} a ${data.endDate}`],
      ["Diária", `R$ ${data.dailyRate}`],
      ["Total", `R$ ${data.totalAmount}`],
    ];
    y = this.table(page, font, bold, rows, y);

    page.drawText(
      "Ao assinar abaixo, o cliente concorda com os termos e condições da locação.",
      { x: 56, y: y - 24, size: 10, font, color: MUTED },
    );
    page.drawText("_______________________________", {
      x: 56,
      y: y - 80,
      size: 12,
      font,
      color: INK,
    });
    page.drawText("Assinatura do cliente", {
      x: 56,
      y: y - 96,
      size: 9,
      font,
      color: MUTED,
    });

    this.footer(page, font);
    return this.save(doc);
  }

  private async newDocument() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]); // A4
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    return { doc, page, font, bold };
  }

  private header(
    page: PDFPage,
    bold: PDFFont,
    font: PDFFont,
    title: string,
  ): number {
    const { width, height } = page.getSize();
    page.drawRectangle({ x: 0, y: height - 8, width, height: 8, color: BRAND });
    page.drawText("PISTA LIVRE", {
      x: 56,
      y: height - 56,
      size: 20,
      font: bold,
      color: BRAND,
    });
    page.drawText(title, {
      x: 56,
      y: height - 84,
      size: 13,
      font,
      color: INK,
    });
    return height - 130;
  }

  private table(
    page: PDFPage,
    font: PDFFont,
    bold: PDFFont,
    rows: [string, string][],
    startY: number,
  ): number {
    let y = startY;
    for (const [label, value] of rows) {
      page.drawText(label, { x: 56, y, size: 11, font: bold, color: MUTED });
      page.drawText(value, { x: 220, y, size: 11, font, color: INK });
      y -= 28;
    }
    return y;
  }

  private footer(page: PDFPage, font: PDFFont): void {
    page.drawText("Gerado por Pista Livre", {
      x: 56,
      y: 40,
      size: 8,
      font,
      color: MUTED,
    });
  }

  private async save(doc: PDFDocument): Promise<Buffer> {
    const bytes = await doc.save();
    return Buffer.from(bytes);
  }
}
