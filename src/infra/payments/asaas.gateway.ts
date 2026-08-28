import { UnauthorizedError, ValidationError } from "@/core/shared/errors";
import type {
  CreateChargeInput,
  CreateChargeResult,
  PaymentGateway,
  PaymentWebhookEvent,
} from "@/core/ports/payment-gateway.port";

interface AsaasConfig {
  apiUrl: string;
  apiKey: string;
  webhookToken: string;
}

const BILLING_TYPE: Record<CreateChargeInput["method"], string> = {
  PIX: "PIX",
  BOLETO: "BOLETO",
  CREDIT_CARD: "CREDIT_CARD",
};

/** Asaas payment provider adapter. Isolates all Asaas-specific HTTP + payload shapes. */
export class AsaasGateway implements PaymentGateway {
  constructor(private readonly config: AsaasConfig) {}

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    const customer = await this.request<{ id: string }>("/customers", {
      name: input.customer.name,
      cpfCnpj: input.customer.document,
      email: input.customer.email,
    });

    const payment = await this.request<{
      id: string;
      status: string;
      invoiceUrl?: string;
    }>("/payments", {
      customer: customer.id,
      billingType: BILLING_TYPE[input.method],
      value: input.amount,
      dueDate: input.dueDate,
      description: input.description,
      externalReference: input.externalReference,
    });

    return {
      externalId: payment.id,
      status: payment.status,
      invoiceUrl: payment.invoiceUrl,
    };
  }

  parseWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): PaymentWebhookEvent {
    const token = headers["asaas-access-token"];
    if (!this.config.webhookToken || token !== this.config.webhookToken) {
      throw new UnauthorizedError("Invalid Asaas webhook token");
    }

    let body: {
      id?: string;
      event: string;
      payment?: {
        id: string;
        status: string;
        externalReference?: string;
      };
    };
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new ValidationError("Malformed Asaas webhook body");
    }

    if (!body.payment?.id) {
      throw new ValidationError("Asaas webhook missing payment data");
    }

    return {
      eventId: body.id ?? `${body.event}:${body.payment.id}`,
      eventType: body.event,
      externalPaymentId: body.payment.id,
      externalReference: body.payment.externalReference,
      status: body.payment.status,
    };
  }

  private async request<T>(path: string, payload: unknown): Promise<T> {
    const res = await fetch(`${this.config.apiUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        access_token: this.config.apiKey,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new ValidationError(
        `Asaas request to ${path} failed (${res.status}): ${detail}`,
      );
    }
    return (await res.json()) as T;
  }
}
