/**
 * One-off (idempotent) backfill that encrypts existing PII columns in place,
 * after FIELD_ENCRYPTION_KEY is set. Reads RAW column values (bypassing the
 * repositories, which would decrypt) and rewrites them through the cipher —
 * `encrypt` skips already-encrypted values, so re-running is safe.
 *
 * Fields (must match the repositories):
 *   Customer.rg, Customer.driverLicense
 *   WalletMethod.pixKey
 *   ReimbursementRequest.pixKey
 *   User.cpf
 *
 * Run: npm run db:backfill:encrypt  (no-op when the key isn't configured).
 */
import { prisma } from "../src/infra/db/prisma";
import { fieldCipher } from "../src/infra/crypto/field-cipher";

async function main(): Promise<void> {
  if (!fieldCipher.enabled) {
    console.log(
      "[backfill-encrypt] FIELD_ENCRYPTION_KEY not set — nothing to do.",
    );
    return;
  }

  let customers = 0;
  for (const c of await prisma.customer.findMany({
    select: { id: true, rg: true, driverLicense: true },
  })) {
    const rg = fieldCipher.encrypt(c.rg);
    const driverLicense = fieldCipher.encrypt(c.driverLicense);
    if (rg !== c.rg || driverLicense !== c.driverLicense) {
      await prisma.customer.update({
        where: { id: c.id },
        data: { rg, driverLicense },
      });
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
