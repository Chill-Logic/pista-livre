/**
 * A customer as the payment provider (Asaas) knows it. Read-through: we never
 * mirror this — it's fetched live to show what exists on the provider side.
 */
export interface AsaasCustomerRef {
  id: string;
  name: string;
  document: string; // cpfCnpj (digits, as returned)
  email: string | null;
  phone: string | null;
}

/**
 * Read-through port for the payment provider. Separate from PaymentGateway
 * (write, on-demand) so the composition root makes explicit what is queried
 * live vs. what we persist. Balance/statements will live here too.
 */
export interface PaymentReadPort {
  listCustomers(params?: {
    offset?: number;
    limit?: number;
  }): Promise<{ items: AsaasCustomerRef[]; hasMore: boolean }>;
}
