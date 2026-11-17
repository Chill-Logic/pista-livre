import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import type { PaymentRepository } from "../payments/payment.repository";
import { stampInBrasilia, todayCalendarInBrasilia } from "../shared/date";
import { slugify } from "../shared/slug";
import { NotFoundError, ValidationError } from "../shared/errors";
import type { RentalRepository } from "./rental.repository";
import type { RentReceiptRepository } from "./rent-receipt.repository";
import type { CustomerDebtService } from "../customer-debts/customer-debt.service";
import type { CustomerDebtOrigin } from "../customer-debts/customer-debt.entity";
import { buildRentStatement, type StatementMode } from "./rent-statement";
import {
  RENT_STATEMENT_CSS,
  renderRentStatementHtml,
  type RentStatementReportModel,
} from "./rent-statement-report.html";

/** yyyymmdd de uma data de calendário (UTC). */
const yyyymmdd = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");

/**
 * `extrato-<cliente>-<placa>-<de>-a-<até>-<yyyymmddhhmmss>-<modelo>.pdf`: quem,
 * qual veículo, que período, QUANDO saiu (Brasília — dois extratos do mesmo
 * cliente no mesmo dia não colidem) e em que modelo, para quem recebe no
 * WhatsApp saber o que está abrindo.
 */
function statementFileName(model: RentStatementReportModel): string {
  const s = model.statement;
  const mode = s.mode === "BY_DAY" ? "dia-a-dia" : "saldo-devedor";
  return [
    "extrato",
    slugify(model.customerName),
    slugify(model.plate),
    `${yyyymmdd(s.from)}-a-${yyyymmdd(s.through)}`,
    stampInBrasilia(),
    mode,
  ].join("-") + ".pdf";
}

/** Janela do extrato (o mesmo filtro da conciliação na tela). */
export interface StatementPeriod {
  from?: Date | null;
  through?: Date | null;
}

/** Período + como os pagamentos aparecem no calendário. */
export interface StatementOptions extends StatementPeriod {
  mode?: StatementMode;
  /** The partner's view: the customer's own debts (sinistro, avaria…) stay out. */
  omitDebts?: boolean;
  /**
   * Staff only: how to word the termination reasons. Absent (the customer's
   * statement) → only "Rescindida em dd/mm/aaaa", never why (e.g. inadimplência).
   */
  terminationReasonsLabel?: (reasons: readonly string[], otherReason: string | null) => string;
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
    private readonly customerDebts: CustomerDebtService,
    private readonly htmlPdf: HtmlPdfRenderer,
  ) {}

  /** Monta o modelo (sem Chromium — dá para conferir sozinho). */
  async buildModel(
    rentalId: string,
    options?: StatementOptions,
    originLabel: (origin: CustomerDebtOrigin) => string = (o) => o,
  ): Promise<RentStatementReportModel> {
    const rental = await this.rentals.findById(rentalId);
    if (!rental) throw new NotFoundError("Locação", rentalId);
    const [charges, receipts] = await Promise.all([
      this.payments.listByRental(rentalId),
      this.receipts.listByRental(rentalId),
    ]);
    const statement = buildRentStatement({
      rental,
      charges,
      receipts,
      today: todayCalendarInBrasilia(),
      period: options,
      mode: options?.mode,
    });
    if (!statement) {
      throw new ValidationError("Esta locação ainda não tem extrato de aluguel");
    }
    // Os débitos do cliente com a origem (ele precisa saber o que está pagando).
    const { standings } = options?.omitDebts ? { standings: [] } : await this.customerDebts.overview(rental.customer.id);
    const ddmm = (d: Date) =>
      d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
    const debts = standings.map((s) => ({
      label: `${originLabel(s.debt.origin)} (${ddmm(s.debt.incurredAt)})`,
      description: s.debt.description,
      amount: s.debt.amount,
      balance: s.balance,
    }));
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
      debts,
      termination: rental.termination
        ? {
            dateLabel: rental.termination.date.toLocaleDateString("pt-BR", { timeZone: "UTC" }),
            reasons: options?.terminationReasonsLabel
              ? options.terminationReasonsLabel(rental.termination.reasons, rental.termination.otherReason)
              : null,
          }
        : null,
    };
  }

  async generatePdf(
    rentalId: string,
    options?: StatementOptions,
    originLabel?: (origin: CustomerDebtOrigin) => string,
  ): Promise<{ fileName: string; pdf: Buffer }> {
    const model = await this.buildModel(rentalId, options, originLabel);
    const pdf = await this.htmlPdf.fromHtml(renderRentStatementHtml(model), {
      title: `Extrato — ${model.customerName}`,
      css: RENT_STATEMENT_CSS,
    });
    return { fileName: statementFileName(model), pdf };
  }
}
