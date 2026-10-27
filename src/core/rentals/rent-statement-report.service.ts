import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import type { PaymentRepository } from "../payments/payment.repository";
import { todayCalendarInBrasilia } from "../shared/date";
import { NotFoundError, ValidationError } from "../shared/errors";
import type { RentalRepository } from "./rental.repository";
import { buildDailyRentStatement } from "./rent-statement";
import {
  RENT_STATEMENT_CSS,
  renderRentStatementHtml,
  type RentStatementReportModel,
} from "./rent-statement-report.html";

/**
 * Extrato da diária em PDF para mandar ao locatário (WhatsApp): quanto falta,
 * o calendário dia a dia e os pix dele. Mesma conta da conciliação da tela.
 */
export class RentStatementReportService {
  constructor(
    private readonly rentals: RentalRepository,
    private readonly payments: PaymentRepository,
    private readonly htmlPdf: HtmlPdfRenderer,
  ) {}

  /** Monta o modelo (sem Chromium — dá para conferir sozinho). */
  async buildModel(rentalId: string): Promise<RentStatementReportModel> {
    const rental = await this.rentals.findById(rentalId);
    if (!rental) throw new NotFoundError("Locação", rentalId);
    const statement = buildDailyRentStatement({
      rental,
      charges: await this.payments.listByRental(rentalId),
      today: todayCalendarInBrasilia(),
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
  ): Promise<{ fileName: string; pdf: Buffer }> {
    const model = await this.buildModel(rentalId);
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
