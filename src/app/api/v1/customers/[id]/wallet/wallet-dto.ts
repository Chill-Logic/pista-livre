import type { WalletMethod } from "@/core/wallet/wallet-method.entity";
import { ValidationError } from "@/core/shared/errors";
import { hitRateLimit } from "@/lib/rate-limit";

/** A pix key of the customer's wallet (validated via DICT; card is scaffold-only, never exposed). */
export function toWalletDto(m: WalletMethod) {
  return {
    id: m.id,
    label: m.label,
    isDefault: m.isDefault,
    pixKey: m.pixKey,
    pixKeyType: m.pixKeyType,
    ownerName: m.ownerName,
    ownerDocument: m.ownerDocument,
    bank: m.bank,
    validatedAt: m.validatedAt,
  };
}

/** Same DICT throttle as the gestão (20/min per staff user): the lookup enumerates keys. */
export function assertStaffDictBudget(staffId: string): void {
  const rl = hitRateLimit(`dict:staff:${staffId}`, { limit: 20, windowMs: 60_000 });
  if (!rl.allowed) throw new ValidationError("Muitas consultas. Aguarde um instante.");
}
