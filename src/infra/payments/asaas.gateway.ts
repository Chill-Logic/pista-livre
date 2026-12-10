import { timingSafeEqual } from "node:crypto";
import {
  ProviderError,
  ProviderUncertainError,
  UnauthorizedError,
  ValidationError,
} from "@/core/shared/errors";
import type {
  AsaasCustomerData,
  CreateCardChargeInput,
  CreateCardChargeResult,
  CreateChargeInput,
  CreateChargeResult,
  CreateTransferInput,
  NotificationUpdate,
  ParsedWebhook,
  PaymentGateway,
} from "@/core/ports/payment-gateway.port";
import type {
  AsaasChargeRef,
  AsaasCustomerRef,
  AsaasNotification,
  AsaasInvoiceRef,
  AsaasTransaction,
  PaymentReadPort,
  PixQrCode,
} from "@/core/ports/payment-read.port";
import { FISCAL } from "@/infra/config/fiscal";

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

const onlyDigits = (v: string | null): string => (v ?? "").replace(/\D/g, "");

/**
 * Normalize an Asaas fine config to a % of the charge. We always send fine as
 * PERCENTAGE, but a charge created outside our system may use a FIXED amount —
 * convert it to the equivalent % so the accrual math is uniform. Returns null
 * when no fine is set.
 */
function normalizeFinePercent(
  fine: { value?: number; type?: string } | undefined,
  chargeValue: number,
): number | null {
  const v = fine?.value;
  if (v == null || v <= 0) return null;
  if (fine?.type === "FIXED") {
    return chargeValue > 0 ? (v / chargeValue) * 100 : null;
  }
  return v; // PERCENTAGE (or unspecified — Asaas default)
}

/** Constant-time string compare (avoids leaking the webhook token via timing). */
function safeEqual(a: string | undefined, b: string): boolean {
  if (!a) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Extract the human-readable message(s) from an Asaas error body
 * ({errors:[{code, description}]}). Returns null if the body isn't that shape,
 * so the caller can fall back to a generic message.
 */
function parseAsaasErrors(rawBody: string): string | null {
  try {
    const parsed = JSON.parse(rawBody) as {
      errors?: Array<{ description?: string }>;
    };
    const messages = (parsed.errors ?? [])
      .map((e) => e.description?.trim())
      .filter((d): d is string => Boolean(d));
    return messages.length ? messages.join(" ") : null;
  } catch {
    return null;
  }
}

/** Map our customer profile to the Asaas request body (city/UF derive from CEP). */
function customerPayload(data: AsaasCustomerData): Record<string, string> {
  const body: Record<string, string> = {
    name: data.name,
    cpfCnpj: onlyDigits(data.document),
  };
  const mobilePhone = onlyDigits(data.phone);
  const postalCode = onlyDigits(data.postalCode);
  if (data.email) body.email = data.email;
  if (mobilePhone) body.mobilePhone = mobilePhone;
  if (postalCode) body.postalCode = postalCode;
  if (data.address) body.address = data.address;
  if (data.addressNumber) body.addressNumber = data.addressNumber;
  if (data.complement) body.complement = data.complement;
  if (data.province) body.province = data.province;
  // O Asaas manda cópia das notificações de cobrança para estes endereços.
  const extra = (data.additionalEmails ?? []).filter(Boolean);
  if (extra.length) body.additionalEmails = extra.join(",");
  return body;
}

/** Asaas payment provider adapter. Isolates all Asaas-specific HTTP + payload shapes. */
export class AsaasGateway implements PaymentGateway, PaymentReadPort {
  // Config is resolved lazily (per call) so it can come from the DB Integration
  // (editable by staff) with an env fallback — not frozen at construction.
  constructor(private readonly getConfig: () => Promise<AsaasConfig>) {}

  async listCustomers(
    params: { offset?: number; limit?: number } = {},
  ): Promise<{ items: AsaasCustomerRef[]; hasMore: boolean }> {
    const res = await this.request<{
      data?: Array<{
        id: string;
        name: string;
        cpfCnpj?: string;
        email?: string;
        phone?: string;
        mobilePhone?: string;
      }>;
      hasMore?: boolean;
    }>("/customers", {
      method: "GET",
      query: {
        offset: String(params.offset ?? 0),
        limit: String(params.limit ?? 100),
      },
    });

    const items = (res.data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      document: c.cpfCnpj ?? "",
      email: c.email ?? null,
      phone: c.mobilePhone ?? c.phone ?? null,
    }));
    return { items, hasMore: Boolean(res.hasMore) };
  }

  async customerNotificationsDisabled(
    asaasCustomerId: string,
  ): Promise<boolean> {
    const res = await this.request<{ notificationDisabled?: boolean }>(
      `/customers/${asaasCustomerId}`,
      { method: "GET" },
    );
    return res.notificationDisabled === true;
  }

  async setCustomerNotificationsDisabled(
    asaasCustomerId: string,
    disabled: boolean,
  ): Promise<void> {
    // Só o campo: o Asaas mantém o que não vem na requisição.
    await this.request(`/customers/${asaasCustomerId}`, {
      method: "PUT",
      body: { notificationDisabled: disabled },
    });
  }

  async listCustomerNotifications(
    asaasCustomerId: string,
  ): Promise<AsaasNotification[]> {
    const res = await this.request<{
      data?: Array<{
        id: string;
        event?: string;
        enabled?: boolean;
        emailEnabledForProvider?: boolean;
        smsEnabledForProvider?: boolean;
        emailEnabledForCustomer?: boolean;
        smsEnabledForCustomer?: boolean;
        whatsappEnabledForCustomer?: boolean;
        phoneCallEnabledForCustomer?: boolean;
        scheduleOffset?: number;
      }>;
    }>(`/customers/${asaasCustomerId}/notifications`, { method: "GET" });

    return (res.data ?? []).map((n) => ({
      id: n.id,
      event: n.event ?? "",
      enabled: n.enabled ?? false,
      emailEnabledForProvider: n.emailEnabledForProvider ?? false,
      smsEnabledForProvider: n.smsEnabledForProvider ?? false,
      emailEnabledForCustomer: n.emailEnabledForCustomer ?? false,
      smsEnabledForCustomer: n.smsEnabledForCustomer ?? false,
      whatsappEnabledForCustomer: n.whatsappEnabledForCustomer ?? false,
      phoneCallEnabledForCustomer: n.phoneCallEnabledForCustomer ?? false,
      scheduleOffset: n.scheduleOffset ?? 0,
    }));
  }

  async updateCustomerNotifications(
    asaasCustomerId: string,
    notifications: NotificationUpdate[],
  ): Promise<void> {
    if (!notifications.length) return;
    await this.request("/notifications/batch", {
      method: "PUT",
      body: { customer: asaasCustomerId, notifications },
    });
  }

  async listCustomerCharges(
    asaasCustomerId: string,
  ): Promise<AsaasChargeRef[]> {
    const res = await this.request<{
      data?: Array<{
        id: string;
        status: string;
        value: number;
        interestValue?: number;
        fine?: { value?: number; type?: string };
        interest?: { value?: number };
        dueDate?: string;
        description?: string;
        billingType?: string;
        invoiceUrl?: string;
        externalReference?: string;
        paymentDate?: string;
        clientPaymentDate?: string;
        confirmedDate?: string;
        netValue?: number;
        originalValue?: number | null;
      }>;
    }>("/payments", {
      method: "GET",
      query: { customer: asaasCustomerId, limit: "100" },
    });

    return (res.data ?? []).map((p) => ({
      id: p.id,
      status: p.status,
      value: p.value,
      interestValue: p.interestValue ?? null,
      finePercent: normalizeFinePercent(p.fine, p.value),
      interestPercent: p.interest?.value ?? null,
      dueDate: p.dueDate ?? null,
      description: p.description ?? null,
      billingType: p.billingType ?? null,
      invoiceUrl: p.invoiceUrl ?? null,
      externalReference: p.externalReference ?? null,
      paidDate: p.paymentDate ?? null,
      clientPaymentDate: p.clientPaymentDate ?? null,
      confirmedDate: p.confirmedDate ?? null,
      netValue: p.netValue ?? null,
      originalValue: p.originalValue ?? null,
    }));
  }

  async listAllCharges(
    params: { offset?: number; limit?: number; externalReference?: string } = {},
  ): Promise<{
    items: (AsaasChargeRef & { asaasCustomerId: string | null })[];
    hasMore: boolean;
  }> {
    const res = await this.request<{
      data?: Array<{
        id: string;
        status: string;
        value: number;
        interestValue?: number;
        fine?: { value?: number; type?: string };
        interest?: { value?: number };
        dueDate?: string;
        description?: string;
        billingType?: string;
        invoiceUrl?: string;
        externalReference?: string;
        paymentDate?: string;
        clientPaymentDate?: string;
        confirmedDate?: string;
        netValue?: number;
        originalValue?: number | null;
        customer?: string;
      }>;
      hasMore?: boolean;
    }>("/payments", {
      method: "GET",
      query: {
        offset: String(params.offset ?? 0),
        limit: String(params.limit ?? 100),
        ...(params.externalReference ? { externalReference: params.externalReference } : {}),
      },
    });

    const items = (res.data ?? []).map((p) => ({
      id: p.id,
      status: p.status,
      value: p.value,
      interestValue: p.interestValue ?? null,
      finePercent: normalizeFinePercent(p.fine, p.value),
      interestPercent: p.interest?.value ?? null,
      dueDate: p.dueDate ?? null,
      description: p.description ?? null,
      billingType: p.billingType ?? null,
      invoiceUrl: p.invoiceUrl ?? null,
      externalReference: p.externalReference ?? null,
      paidDate: p.paymentDate ?? null,
      clientPaymentDate: p.clientPaymentDate ?? null,
      confirmedDate: p.confirmedDate ?? null,
      netValue: p.netValue ?? null,
      originalValue: p.originalValue ?? null,
      asaasCustomerId: p.customer ?? null,
    }));
    return { items, hasMore: Boolean(res.hasMore) };
  }

  async getAccountCardFees(): Promise<
    import("@/core/payment-links/provider-card-fees").ProviderAccountFees | null
  > {
    try {
      type Card = {
        operationValue?: number;
        oneInstallmentPercentage?: number;
        upToSixInstallmentsPercentage?: number;
        upToTwelveInstallmentsPercentage?: number;
        upToTwentyOneInstallmentsPercentage?: number;
        discountOneInstallmentPercentage?: number | null;
        discountUpToSixInstallmentsPercentage?: number | null;
        discountUpToTwelveInstallmentsPercentage?: number | null;
        discountUpToTwentyOneInstallmentsPercentage?: number | null;
        discountExpiration?: string | null;
      };
      const res = await this.request<{
        payment?: { creditCard?: Card };
        anticipation?: {
          creditCard?: {
            detachedMonthlyFeeValue?: number;
            installmentMonthlyFeeValue?: number;
          };
        };
      }>("/myAccount/fees/", { method: "GET" });
      const c = res.payment?.creditCard;
      if (!c) return null;
      const n = (v: unknown) =>
        typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0;
      const hasDiscount =
        c.discountOneInstallmentPercentage != null && c.discountExpiration;
      return {
        regular: {
          one: n(c.oneInstallmentPercentage),
          upToSix: n(c.upToSixInstallmentsPercentage),
          upToTwelve: n(c.upToTwelveInstallmentsPercentage),
          upToTwentyOne: n(c.upToTwentyOneInstallmentsPercentage),
        },
        discount: hasDiscount
          ? {
              one: n(c.discountOneInstallmentPercentage),
              upToSix: n(
                c.discountUpToSixInstallmentsPercentage ??
                  c.upToSixInstallmentsPercentage,
              ),
              upToTwelve: n(
                c.discountUpToTwelveInstallmentsPercentage ??
                  c.upToTwelveInstallmentsPercentage,
              ),
              upToTwentyOne: n(
                c.discountUpToTwentyOneInstallmentsPercentage ??
                  c.upToTwentyOneInstallmentsPercentage,
              ),
            }
          : null,
        discountExpiration: hasDiscount
          ? String(c.discountExpiration).slice(0, 10)
          : null,
        operationValue: n(c.operationValue),
        anticipation: {
          single: n(res.anticipation?.creditCard?.detachedMonthlyFeeValue),
          installments: n(
            res.anticipation?.creditCard?.installmentMonthlyFeeValue,
          ),
        },
      };
    } catch (e) {
      console.warn(
        "[asaas] taxas da conta indisponíveis:",
        (e as Error).message,
      );
      return null;
    }
  }

  async getPixQrCode(chargeId: string): Promise<PixQrCode | null> {
    try {
      const res = await this.request<{
        encodedImage?: string;
        payload?: string;
        expirationDate?: string;
      }>(`/payments/${chargeId}/pixQrCode`, { method: "GET" });
      return res.encodedImage && res.payload
        ? {
            encodedImage: res.encodedImage,
            payload: res.payload,
            expirationDate: res.expirationDate ?? null,
          }
        : null;
    } catch {
      // Not payable by pix (e.g. boleto-only) or transient error — no QR.
      return null;
    }
  }

  async lookupPixKey(
    type: string,
    key: string,
  ): Promise<import("@/core/ports/payment-read.port").PixKeyOwner | null> {
    // CPF/CNPJ/PHONE resolve as digits; EMAIL/EVP go as-is (mirror transfers).
    const value =
      type === "EMAIL" || type === "EVP" ? key.trim() : onlyDigits(key);
    try {
      const res = await this.request<{
        key?: string;
        owner?: { name?: string; cpfCnpj?: string };
        financialInstitution?: { name?: string; bank?: { name?: string } };
        ispbName?: string;
      }>("/pix/addressKeys/external", {
        method: "GET",
        query: { type, key: value },
      });
      if (!res.owner?.name) return null;
      return {
        key: res.key ?? value,
        ownerName: res.owner.name,
        ownerDocument: res.owner.cpfCnpj ?? null,
        bank:
          res.financialInstitution?.bank?.name ??
          res.financialInstitution?.name ??
          res.ispbName ??
          null,
      };
    } catch {
      // 400 (chave inválida/inexistente) or transient — treat as unresolved.
      return null;
    }
  }

  async getBalance(): Promise<number> {
    const res = await this.request<{ balance?: number }>("/finance/balance", {
      method: "GET",
    });
    return res.balance ?? 0;
  }

  async listTransactions(
    params: {
      offset?: number;
      limit?: number;
      startDate?: string;
      finishDate?: string;
    } = {},
  ): Promise<{ items: AsaasTransaction[]; hasMore: boolean }> {
    const query: Record<string, string> = {
      offset: String(params.offset ?? 0),
      limit: String(params.limit ?? 20),
      order: "desc",
    };
    if (params.startDate) query.startDate = params.startDate;
    if (params.finishDate) query.finishDate = params.finishDate;

    const res = await this.request<{
      data?: Array<{
        id: string;
        value: number;
        balance?: number;
        date?: string;
        type?: string;
        description?: string;
      }>;
      hasMore?: boolean;
    }>("/financialTransactions", { method: "GET", query });

    const items = (res.data ?? []).map((t) => ({
      id: t.id,
      value: t.value,
      balance: t.balance ?? null,
      date: t.date ?? null,
      type: t.type ?? null,
      description: t.description ?? null,
    }));
    return { items, hasMore: Boolean(res.hasMore) };
  }

  async listCustomerInvoices(
    asaasCustomerId: string,
  ): Promise<AsaasInvoiceRef[]> {
    const res = await this.request<{
      data?: Array<{
        id: string;
        status: string;
        value: number;
        serviceDescription?: string;
        effectiveDate?: string;
        pdfUrl?: string;
        number?: string;
        externalReference?: string;
      }>;
    }>("/invoices", {
      method: "GET",
      query: { customer: asaasCustomerId, limit: "100" },
    });
    return (res.data ?? []).map((i) => ({
      id: i.id,
      status: i.status,
      value: i.value,
      serviceDescription: i.serviceDescription ?? null,
      effectiveDate: i.effectiveDate ?? null,
      pdfUrl: i.pdfUrl ?? null,
      number: i.number ?? null,
      externalReference: i.externalReference ?? null,
    }));
  }

  async findOrCreateCustomer(data: AsaasCustomerData): Promise<{ id: string }> {
    const cpfCnpj = data.document.replace(/\D/g, "");

    // Reuse an existing Asaas customer for this document instead of creating a
    // duplicate on every charge. CPF/CNPJ is the natural key on both sides.
    const found = await this.request<{ data?: Array<{ id: string }> }>(
      "/customers",
      { method: "GET", query: { cpfCnpj } },
    );
    const existing = found.data?.[0]?.id;
    if (existing) return { id: existing };

    const created = await this.request<{ id: string }>("/customers", {
      body: customerPayload(data),
    });
    return { id: created.id };
  }

  async updateCustomer(
    asaasCustomerId: string,
    data: AsaasCustomerData,
  ): Promise<void> {
    await this.request(`/customers/${asaasCustomerId}`, {
      method: "PUT",
      body: customerPayload(data),
    });
  }

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    const payment = await this.request<{
      id: string;
      status: string;
      invoiceUrl?: string;
    }>("/payments", {
      body: {
        customer: input.asaasCustomerId,
        billingType:
          input.method === "PIX" && input.withBoleto
            ? "BOLETO"
            : BILLING_TYPE[input.method],
        value: input.amount,
        dueDate: input.dueDate,
        description: input.description,
        externalReference: input.externalReference,
        // Multa (% do valor) e juros (% ao mês) aplicados após o vencimento.
        ...(input.finePercent != null
          ? { fine: { value: input.finePercent, type: "PERCENTAGE" } }
          : {}),
        ...(input.interestPercent != null
          ? { interest: { value: input.interestPercent } }
          : {}),
      },
    });

    return {
      externalId: payment.id,
      status: payment.status,
      invoiceUrl: payment.invoiceUrl,
    };
  }

  /**
   * Cartão na hora: `POST /payments` com billingType CREDIT_CARD e os dados do
   * cartão — o Asaas tokeniza e cobra numa chamada só, e responde aprovado
   * (CONFIRMED) ou recusado (400 com a descrição). O corpo NUNCA vai para log:
   * `request` só registra o caminho em falha de rede, e o erro do Asaas sai
   * pela descrição dele, que não traz o cartão.
   */
  async createCardCharge(
    input: CreateCardChargeInput,
  ): Promise<CreateCardChargeResult> {
    const many = input.installments > 1;
    const payment = await this.request<{
      id: string;
      status: string;
      installment?: string | null;
      creditCard?: {
        creditCardNumber?: string | null;
        creditCardBrand?: string | null;
      } | null;
    }>("/payments", {
      body: {
        customer: input.asaasCustomerId,
        billingType: "CREDIT_CARD",
        dueDate: input.dueDate,
        description: input.description,
        externalReference: input.externalReference,
        ...(many
          ? {
              installmentCount: input.installments,
              totalValue: input.totalValue,
            }
          : { value: input.totalValue }),
        creditCard: input.card,
        creditCardHolderInfo: input.holderInfo,
        remoteIp: input.remoteIp,
      },
    });
    return {
      externalId: payment.id,
      installmentId: payment.installment ?? null,
      status: payment.status,
      last4: payment.creditCard?.creditCardNumber ?? null,
      brand: payment.creditCard?.creditCardBrand ?? null,
    };
  }

  /**
   * "Recebido em dinheiro" no Asaas: a cobrança sai do fluxo de cobrança do
   * provedor (para de notificar/vencer) registrando o valor e a data que o
   * cliente de fato pagou por fora.
   */
  async receiveChargeInCash(
    externalId: string,
    input: { value: number; paidDate: string; notifyCustomer?: boolean },
  ): Promise<{ status: string }> {
    const payment = await this.request<{ status: string }>(
      `/payments/${externalId}/receiveInCash`,
      {
        body: {
          paymentDate: input.paidDate,
          value: input.value,
          notifyCustomer: input.notifyCustomer ?? false,
        },
      },
    );
    return { status: payment.status };
  }

  async issueInvoice(input: {
    asaasCustomerId: string;
    serviceDescription: string;
    value: number;
    effectiveDate: string;
    observations?: string;
    externalReference?: string;
  }): Promise<{ externalId: string; status: string; pdfUrl: string | null }> {
    const invoice = await this.request<{
      id: string;
      status: string;
      pdfUrl?: string;
    }>("/invoices", {
      body: {
        customer: input.asaasCustomerId,
        serviceDescription: input.serviceDescription,
        value: input.value,
        effectiveDate: input.effectiveDate,
        observations: input.observations ?? FISCAL.observations,
        ...(input.externalReference
          ? { externalReference: input.externalReference }
          : {}),
        deductions: 0,
        // Asaas requires the municipal service explicitly (it doesn't inherit
        // from the account default). code + name are enough (id not needed).
        ...(FISCAL.municipalServiceCode
          ? { municipalServiceCode: FISCAL.municipalServiceCode }
          : {}),
        ...(FISCAL.municipalServiceName
          ? { municipalServiceName: FISCAL.municipalServiceName }
          : {}),
        taxes: {
          retainIss: false,
          iss: FISCAL.issRate,
          cofins: 0,
          csll: 0,
          inss: 0,
          ir: 0,
          pis: 0,
          nbsCode: FISCAL.nbsCode,
        },
      },
    });
    return {
      externalId: invoice.id,
      status: invoice.status,
      pdfUrl: invoice.pdfUrl ?? null,
    };
  }

  async cancelInvoice(invoiceId: string): Promise<void> {
    await this.request(`/invoices/${invoiceId}/cancel`, { method: "POST" });
  }

  async setInvoiceExternalReference(
    invoiceId: string,
    externalReference: string,
  ): Promise<void> {
    await this.request(`/invoices/${invoiceId}`, {
      method: "PUT",
      body: { externalReference },
    });
  }

  async setChargeExternalReference(
    externalId: string,
    externalReference: string,
  ): Promise<void> {
    await this.request(`/payments/${externalId}`, {
      method: "PUT",
      body: { externalReference },
    });
  }

  async updateCharge(
    externalId: string,
    input: { amount: number; dueDate: string; description?: string; finePercent?: number },
  ): Promise<CreateChargeResult> {
    const payment = await this.request<{
      id: string;
      status: string;
      invoiceUrl?: string;
    }>(`/payments/${externalId}`, {
      method: "PUT",
      body: {
        value: input.amount,
        dueDate: input.dueDate,
        description: input.description,
        ...(input.finePercent != null ? { fine: { value: input.finePercent, type: "PERCENTAGE" } } : {}),
      },
    });
    return {
      externalId: payment.id,
      status: payment.status,
      invoiceUrl: payment.invoiceUrl,
    };
  }

  async chargeDescription(externalId: string): Promise<string | null> {
    const payment = await this.request<{ description?: string | null }>(`/payments/${externalId}`);
    return payment.description ?? null;
  }

  async deleteCharge(externalId: string): Promise<void> {
    await this.request(`/payments/${externalId}`, { method: "DELETE" });
  }

  async createTransfer(
    input: CreateTransferInput,
  ): Promise<{ id: string; status: string }> {
    // CPF/CNPJ/PHONE keys must be sent as digits; EMAIL/EVP go as-is.
    const key =
      input.pixKeyType === "EMAIL" || input.pixKeyType === "EVP"
        ? input.pixKey.trim()
        : onlyDigits(input.pixKey);

    const transfer = await this.request<{ id: string; status: string }>(
      "/transfers",
      {
        body: {
          value: input.value,
          operationType: "PIX",
          pixAddressKey: key,
          pixAddressKeyType: input.pixKeyType,
          ...(input.description ? { description: input.description } : {}),
        },
      },
    );
    return { id: transfer.id, status: transfer.status };
  }

  /**
   * Authoritative status of a transfer we emitted (`GET /transfers/{id}`). Used to
   * settle a pix-out by READ-BACK — a webhook only says WHICH transfer changed,
   * the status comes from this authenticated call. Returns null when the id is
   * unknown (or the read fails), so a bogus id is a no-op.
   */
  async getTransferStatus(
    providerTransferId: string,
  ): Promise<{ status: string } | null> {
    try {
      const transfer = await this.request<{ status?: string }>(
        `/transfers/${encodeURIComponent(providerTransferId)}`,
        { method: "GET" },
      );
      return transfer.status ? { status: transfer.status } : null;
    } catch {
      // 404 (id desconhecido) or transient — nothing authoritative to apply.
      return null;
    }
  }

  async parseWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<ParsedWebhook> {
    const config = await this.getConfig();
    const token = headers["asaas-access-token"];
    if (!config.webhookToken || !safeEqual(token, config.webhookToken)) {
      throw new UnauthorizedError("Invalid Asaas webhook token");
    }

    let body: {
      id?: string;
      event?: string;
      payment?: {
        id: string;
        status: string;
        externalReference?: string;
        value?: number;
        netValue?: number;
        originalValue?: number | null;
        dueDate?: string;
        paymentDate?: string;
        clientPaymentDate?: string;
        confirmedDate?: string;
        interestValue?: number;
        invoiceUrl?: string;
        fine?: { value?: number; type?: string };
        interest?: { value?: number };
      };
      transfer?: {
        id: string;
        status: string;
      };
      invoice?: {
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

    const eventType = body.event ?? "UNKNOWN";

    // A payment event carries a `payment` object; a transfer (pix out) event
    // carries a `transfer` object → drives reimbursement state. Anything else
    // (INVOICE_*, ...) is not handled yet: classify as `ignored` — never throw —
    // so the handler ACKs with 200 and Asaas keeps its delivery queue running.
    if (body.payment?.id) {
      return {
        kind: "payment",
        event: {
          eventId: body.id ?? `${eventType}:${body.payment.id}`,
          eventType,
          externalPaymentId: body.payment.id,
          externalReference: body.payment.externalReference,
          status: body.payment.status,
          value: body.payment.value,
          dueDate: body.payment.dueDate ?? null,
          paidDate:
            body.payment.paymentDate ?? body.payment.clientPaymentDate ?? null,
          paidValue: body.payment.value ?? null,
          netValue: body.payment.netValue ?? null,
          charge: {
            status: body.payment.status,
            value: body.payment.value ?? null,
            originalValue: body.payment.originalValue ?? null,
            interestValue: body.payment.interestValue ?? null,
            dueDate: body.payment.dueDate ?? null,
            netValue: body.payment.netValue ?? null,
            paymentDate: body.payment.paymentDate ?? null,
            clientPaymentDate: body.payment.clientPaymentDate ?? null,
            confirmedDate: body.payment.confirmedDate ?? null,
            invoiceUrl: body.payment.invoiceUrl ?? null,
            finePercent: body.payment.fine ? normalizeFinePercent(body.payment.fine, body.payment.originalValue ?? body.payment.value ?? 0) : null,
            interestPercent: body.payment.interest?.value ?? null,
          },
        },
      };
    }

    if (body.transfer?.id) {
      return {
        kind: "transfer",
        event: {
          eventId: body.id ?? `${eventType}:${body.transfer.id}`,
          eventType,
          externalTransferId: body.transfer.id,
          status: body.transfer.status,
        },
      };
    }

    if (body.invoice?.id) {
      return {
        kind: "invoice",
        event: {
          eventId: body.id ?? `${eventType}:${body.invoice.id}`,
          eventType,
          externalInvoiceId: body.invoice.id,
          status: body.invoice.status,
          externalReference: body.invoice.externalReference,
        },
      };
    }

    return {
      kind: "ignored",
      event: {
        eventId: body.id ?? eventType,
        eventType,
      },
    };
  }

  private async request<T>(
    path: string,
    options: {
      method?: "GET" | "POST" | "PUT" | "DELETE";
      body?: unknown;
      query?: Record<string, string>;
    } = {},
  ): Promise<T> {
    const config = await this.getConfig();
    const url = new URL(`${config.apiUrl}${path}`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      url.searchParams.set(key, value);
    }

    const method = options.method ?? "POST";
    const writes = method !== "GET";
    const res = await fetch(url, {
      method,
      signal: AbortSignal.timeout(30_000),
      headers: {
        "Content-Type": "application/json",
        access_token: config.apiKey,
      },
      body:
        options.body !== undefined ? JSON.stringify(options.body) : undefined,
      // Read-through / on-demand: never serve a cached provider response from
      // Next's Data Cache (it would replay stale results, incl. old errors).
      cache: "no-store",
    }).catch((error: unknown) => {
      console.error("[asaas] request failed", path, error);
      // A timeout or a cut connection does NOT mean nothing reached Asaas: a
      // write may have taken effect there. The caller must find out before
      // retrying (a charge: by its externalReference).
      if (writes) {
        throw new ProviderUncertainError(
          "O Asaas não respondeu a tempo: não dá para saber se a operação foi feita. Confira antes de repetir.",
        );
      }
      throw new ProviderError("Asaas indisponível no momento. Tente de novo.");
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      // Asaas errors come as {errors:[{code, description}]}. Surface the human
      // description (e.g. "A chave informada não foi encontrada.") so staff sees
      // a clean message instead of raw JSON; fall back to the raw body.
      const description = parseAsaasErrors(detail);
      // 5xx on a write: Asaas may have done it anyway.
      if (writes && res.status >= 500) {
        throw new ProviderUncertainError(
          description ?? `O Asaas falhou (${res.status}) e não dá para saber se a operação foi feita. Confira antes de repetir.`,
        );
      }
      throw new ProviderError(
        description ?? `Falha na comunicação com o Asaas (${res.status})`,
      );
    }
    return (await res.json()) as T;
  }
}
