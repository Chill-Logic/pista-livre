import { container } from "@/infra/container";

/** Read-through balance that may be down or not configured → null, never 500. */
async function safeBalance(read: () => Promise<number | null | undefined>) {
  try {
    return (await read()) ?? null;
  } catch {
    return null;
  }
}

/** Asaas + bank balances; `consolidated` is null when neither answered. */
export async function loadBalances() {
  const [asaas, bank] = await Promise.all([
    safeBalance(() => container.billing.getBalance()),
    safeBalance(async () => (await container.bankReader.getBalance())?.available),
  ]);
  return {
    asaas,
    bank,
    // null when neither source answered (don't show R$ 0,00 as a balance).
    consolidated: asaas == null && bank == null ? null : (asaas ?? 0) + (bank ?? 0),
  };
}
