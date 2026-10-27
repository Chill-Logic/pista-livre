import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import type { PaymentRepository } from "../payments/payment.repository";
import { todayCalendarInBrasilia } from "../shared/date";
import { NotFoundError, ValidationError } from "../shared/errors";
import type { RentalRepository } from "./rental.repository";
import type { RentReceiptRepository } from "./rent-receipt.repository";
import { buildDailyRentStatement } from "./rent-statement";
import {
  RENT_STATEMENT_CSS,
  renderRentStatementHtml,
  type RentStatementReportModel,
} from "./rent-statement-report.html";

/** Janela do extrato (o mesmo filtro da conciliação na tela). */
export interface StatementPeriod {
  from?: Date | null;
  through?: Date | null;
}

/**
 * Extrato da diária em PDF para mandar ao locatário (WhatsApp): quanto falta,
 * o calendário dia a dia e os pix dele. Mesma conta da conciliação da tela.
 */
export class RentStatementReportService {
  constructor(
    private readonly rentals: RentalRepository,
    private readonly payments: PaymentRepository,
    private readonly receipts: RentReceiptRepository,
    private readonly htmlPdf: HtmlPdfRenderer,
  ) {}

  /** Monta o modelo (sem Chromium — dá para conferir sozinho). */
  async buildModel(
    rentalId: string,
    period?: StatementPeriod,
  ): Promise<RentStatementReportModel> {
    const rental = await this.rentals.findById(rentalId);
    if (!rental) throw new NotFoundError("Locação", rentalId);
    const [charges, receipts] = await Promise.all([
      this.payments.listByRental(rentalId),
      this.receipts.listByRental(rentalId),
    ]);
    const statement = buildDailyRentStatement({
      rental,
      charges,
      receipts,
      today: todayCalendarInBrasilia(),
      period,
    });
    if (!statement) {
      throw new ValidationError("Extrato só existe para locação na diária");
    }
    return {
      customerName: rental.customer.name,
      vehicleLabel: `${rental.vehicle.brand} ${rental.vehicle.model}`,
      plate: rental.vehicle.plate,
      generatedAtLabel: new Date().toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Sao_Paulo",
      }),
      statement,
    };
  }

  async generatePdf(
    rentalId: string,
    period?: StatementPeriod,
  ): Promise<{ fileName: string; pdf: Buffer }> {
    const model = await this.buildModel(rentalId, period);
    const pdf = await this.htmlPdf.fromHtml(renderRentStatementHtml(model), {
      title: `Extrato — ${model.customerName}`,
      css: RENT_STATEMENT_CSS,
    });
    const day = todayCalendarInBrasilia().toISOString().slice(0, 10);
    return {
      fileName: `extrato-${model.plate}-${day}.pdf`,
      pdf,
    };
  }
}
