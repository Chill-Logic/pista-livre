import { NotFoundError } from "../shared/errors";
import { onlyDigits } from "../shared/cpf";
import type { Customer } from "../customers/customer.entity";
import type { CustomerRepository } from "../customers/customer.repository";
import type {
  AsaasCustomerData,
  PaymentGateway,
  PaymentMethod,
} from "../ports/payment-gateway.port";
import type {
  AsaasCustomerRef,
  PaymentReadPort,
} from "../ports/payment-read.port";
import { mapAsaasStatus, type Payment, type PaymentPurpose } from "./payment.entity";
import type { PaymentRepository } from "./payment.repository";

/** A local customer that matches an Asaas one by CPF but isn't linked yet. */
export interface ReconcilableMatch {
  customerId: string;
  customerName: string;
  document: string;
  asaasCustomerId: string;
}

/** Map our Customer (source of truth) to the provider's customer payload. */
function toAsaasCustomerData(customer: Customer): AsaasCustomerData {
  return {
    name: customer.name,
    document: customer.document,
    email: customer.email,
    phone: customer.phone,
    postalCode: customer.zip,
    address: customer.addressLine,
    addressNumber: customer.addressNumber,
    complement: customer.complement,
    province: customer.neighborhood,
  };
}

export interface CreateChargeCommand {
  rentalId: string;
  customerId: string;
  method: PaymentMethod;
  amount: number;
  dueDate: string; // ISO date (YYYY-MM-DD)
  purpose: PaymentPurpose;
  label?: string;
  description: string;
}

/**
 * On-demand billing use-cases against the payment provider (Asaas). Charges,
 * pix and transfers are triggered by staff, never automated — so this service
 * holds the write-side orchestration. Read-through queries (balance, statements)
 * live in a separate read port.
 */
export class BillingService {
  constructor(
    private readonly gateway: PaymentGateway,
    private readonly customers: CustomerRepository,
    private readonly payments: PaymentRepository,
    private readonly reader: PaymentReadPort,
  ) {}

  /**
   * Read-through directory of Asaas customers plus the subset that has no local
   * counterpart (matched by CPF). Powers the unified Clientes screen: local rows
   * are tagged "em ambos" when their CPF is here, and `asaasOnly` are the ones to
   * import. Fetches the first page (100) of Asaas customers.
   */
  async getAsaasDirectory(): Promise<{
    asaasCustomers: AsaasCustomerRef[];
    asaasOnly: AsaasCustomerRef[];
    reconcilable: ReconcilableMatch[];
  }> {
    const { items } = await this.reader.listCustomers({ limit: 100 });
    const byCpf = new Map(items.map((i) => [onlyDigits(i.document), i]));
    const locals = await this.customers.findByDocuments(
      items.map((i) => i.document),
    );
    const localCpfs = new Set(locals.map((l) => onlyDigits(l.document)));

    const asaasOnly = items.filter(
      (i) => !localCpfs.has(onlyDigits(i.document)),
    );

    // Same person on both sides, not linked yet → surface it so staff can
    // reconcile with one click.
    const reconcilable = locals.flatMap((l) => {
      if (l.asaasCustomerId) return [];
      const ref = byCpf.get(onlyDigits(l.document));
      return ref
        ? [
            {
              customerId: l.id,
              customerName: l.name,
              document: l.document,
              asaasCustomerId: ref.id,
            },
          ]
        : [];
    });

    return { asaasCustomers: items, asaasOnly, reconcilable };
  }

  /**
   * Return the customer's Asaas id, linking on first use: reuse the stored
   * `asaasCustomerId` if present, otherwise find-or-create at the provider (by
   * CPF) and persist the link so we never recreate a customer per charge.
   */
  async resolveAsaasCustomerId(customerId: string): Promise<string> {
    const customer = await this.customers.findById(customerId);
    if (!customer) throw new NotFoundError("Cliente", customerId);
    if (customer.asaasCustomerId) return customer.asaasCustomerId;

    const { id } = await this.gateway.findOrCreateCustomer(
      toAsaasCustomerData(customer),
    );
    await this.customers.setAsaasCustomerId(customer.id, id);
    return id;
  }

  /**
   * Upsert our (source-of-truth) customer profile into Asaas: create+link if it
   * doesn't exist there yet, then push the full profile incl. address so Asaas
   * can issue NF (it requires a complete customer). Used on both create and edit
   * — creating locally creates on Asaas too (no lazy). Callers run it best-effort
   * so a provider outage never blocks the local write.
   */
  async pushCustomerToAsaas(customerId: string): Promise<void> {
    const asaasCustomerId = await this.resolveAsaasCustomerId(customerId);
    const customer = await this.customers.findById(customerId);
    if (!customer) return;
    await this.gateway.updateCustomer(
      asaasCustomerId,
      toAsaasCustomerData(customer),
    );
  }

  /**
   * Create a charge at the provider and persist the local link (elo fino). We
   * tag it with `externalReference = rentalId` + `purpose` so an inbound webhook
   * can attribute the payment back to the right rental/obligation.
   */
  async createCharge(command: CreateChargeCommand): Promise<Payment> {
    const asaasCustomerId = await this.resolveAsaasCustomerId(command.customerId);
    const externalReference = command.rentalId;

    const result = await this.gateway.createCharge({
      asaasCustomerId,
      method: command.method,
      amount: command.amount,
      dueDate: command.dueDate,
      description: command.description,
      externalReference,
    });

    return this.payments.create({
      rentalId: command.rentalId,
      provider: "asaas",
      externalId: result.externalId,
      externalReference,
      purpose: command.purpose,
      label: command.label ?? null,
      method: command.method,
      status: mapAsaasStatus(result.status),
      amount: command.amount,
      dueDate: command.dueDate ? new Date(command.dueDate) : null,
      invoiceUrl: result.invoiceUrl ?? null,
    });
  }

  /** Charges of a rental (the elo fino rows), newest first. */
  listChargesByRental(rentalId: string): Promise<Payment[]> {
    return this.payments.listByRental(rentalId);
  }
}
