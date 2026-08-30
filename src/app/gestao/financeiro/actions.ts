"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { container } from "@/infra/container";
import { UnauthorizedError } from "@/core/shared/errors";
import { runAction, type ActionState } from "@/lib/action-result";

export interface SyncState extends ActionState {
  summary?: string;
}

/**
 * Reconcile local charges with the Asaas panel (backfill): imports charges we
 * don't have and refreshes status/settlement of the ones we do — so the metrics
 * reflect reality even for charges created outside the system or missed webhooks.
 */
export async function syncChargesAction(): Promise<SyncState> {
  let summary: string | undefined;
  const result = await runAction(async () => {
    const session = await auth();
    if (!session?.user || session.user.kind === "customer") {
      throw new UnauthorizedError("Apenas staff");
    }
    const r = await container.billing.backfillCharges();
    summary = `Importadas ${r.imported} · atualizadas ${r.updated} · ignoradas ${r.skipped}`;
  });

  if (result.ok) revalidatePath("/gestao/financeiro");
  return { ...result, summary };
}
