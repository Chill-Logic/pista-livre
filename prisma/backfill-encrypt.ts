/**
 * One-off (idempotent) backfill that encrypts existing PII columns in place,
 * after FIELD_ENCRYPTION_KEY is set. Reads RAW column values (bypassing the
 * repositories, which would decrypt) and rewrites them through the cipher —
 * `encrypt` skips already-encrypted values, so re-running is safe.
 *
 * Fields (must match the repositories):
 *   Customer.document (+ its blind index documentHash) and CUSTOMER_PII_FIELDS
 *   WalletMethod.pixKey
 *   ReimbursementRequest.pixKey
 *   User.cpf
 *
 * NOT run on boot anymore (removed from railway.json/Dockerfile in 2026-12):
 * every write path in the repositories already encrypts these columns and
 * writes documentHash, and the boot runs since 2026-08-30 filled the old rows.
 * Run it by hand when:
 *   - FIELD_ENCRYPTION_KEY is set for the first time (encrypts the plaintext);
 *   - AUTH_SECRET changes (the blind index is keyed on it: every documentHash
 *     must be recomputed, or login/lookup by CPF stops finding customers);
 *   - after prisma/rotate-encryption-key.ts (its own header asks for it).
 *
 * Run: npm run db:backfill:encrypt  (encryption is a no-op without the key; the
 * blind index is always filled).
 */
import { prisma } from "../src/infra/db/prisma";
import { fieldCipher } from "../src/infra/crypto/field-cipher";
import { onlyDigits } from "../src/core/shared/cpf";
import { CUSTOMER_PII_FIELDS } from "../src/infra/repositories/prisma-customer.repository";

async function main(): Promise<void> {
  // NOTE: this runs even without FIELD_ENCRYPTION_KEY, because the CPF blind
  // index (documentHash) is independent of encryption and MUST be populated for
  // login-by-CPF / uniqueness to work after the migration. When the key is
  // absent, `encrypt` is a passthrough (columns stay plaintext) and only the
  // blind index is filled in.
  let customers = 0;
  for (const c of await prisma.customer.findMany()) {
    // Idempotent: encrypt() no-ops on already-`enc:v1:` values (prefix guard),
    // so re-runs never double-encrypt. The blind index is deterministic, so it
    // settles to the same value. We only decrypt to DERIVE the CPF digits for
    // the index — never to re-encrypt.
    const data: Record<string, string | null> = {
      document: fieldCipher.encrypt(c.document),
      documentHash: fieldCipher.blindIndex(
        onlyDigits(fieldCipher.decrypt(c.document)),
      ),
    };
    for (const field of CUSTOMER_PII_FIELDS) {
      data[field] = fieldCipher.encrypt(
        (c as unknown as Record<string, string | null>)[field] ?? null,
      );
    }

    const changed = Object.entries(data).some(
      ([k, v]) => v !== (c as unknown as Record<string, string | null>)[k],
    );
    if (changed) {
      await prisma.customer.update({ where: { id: c.id }, data });
      customers++;
    }
  }

  let wallets = 0;
  for (const w of await prisma.walletMethod.findMany({
    select: { id: true, pixKey: true },
  })) {
    const pixKey = fieldCipher.encrypt(w.pixKey);
    if (pixKey !== w.pixKey) {
      await prisma.walletMethod.update({
        where: { id: w.id },
        data: { pixKey },
      });
      wallets++;
    }
  }

  let reimbursements = 0;
  for (const r of await prisma.reimbursementRequest.findMany({
    select: { id: true, pixKey: true },
  })) {
    const pixKey = fieldCipher.encrypt(r.pixKey);
    if (pixKey !== r.pixKey) {
      await prisma.reimbursementRequest.update({
        where: { id: r.id },
        data: { pixKey },
      });
      reimbursements++;
    }
  }

  let users = 0;
  for (const u of await prisma.user.findMany({
    select: { id: true, cpf: true },
  })) {
    const cpf = fieldCipher.encrypt(u.cpf);
    if (cpf !== u.cpf) {
      await prisma.user.update({ where: { id: u.id }, data: { cpf } });
      users++;
    }
  }

  console.log(
    `[backfill-encrypt] encrypted: customers=${customers} wallets=${wallets} reimbursements=${reimbursements} users=${users}`,
  );
}

main()
  .catch((error) => {
    console.error("[backfill-encrypt] failed:", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
