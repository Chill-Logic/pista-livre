/**
 * Rotaciona a chave de cifra de PII (`FIELD_ENCRYPTION_KEY`): abre cada valor
 * com a chave ANTIGA e grava cifrado com a NOVA. Existe porque o `fieldCipher`
 * não rotaciona sozinho — `encrypt` pula tudo que já começa com `enc:v1:`, então
 * o backfill do boot nunca re-cifra nada.
 *
 * Lê e escreve as colunas CRUAS (SQL direto), sem passar pelos repositórios,
 * que decifrariam com a chave do processo. Cobre:
 *   customers.document/rg/driverLicense/endereço · users.cpf
 *   wallet_methods.pixKey · reimbursement_requests.pixKey · transfers.pixKey
 *   signature_request_signers.documentation · questionnaire_sessions.draft
 *   bytes dos documentos COMPANY no bucket
 * `integrations.config` fica FORA de propósito: as chaves ali já foram
 * revogadas; as linhas são apagadas e recadastradas pela tela.
 *
 * Garantias:
 *   - Idempotente: tenta a chave nova primeiro e pula o que já foi rotacionado.
 *     Caiu no meio, roda de novo.
 *   - Falha ruidosa e SEM escrita parcial no banco: tudo é conferido antes de
 *     gravar; valor que não abre com nenhuma das duas chaves aborta a execução
 *     listando os ids. Cada tabela grava numa transação.
 *   - Varre o schema inteiro atrás de `enc:v1:` em coluna que NÃO está na lista
 *     acima — campo cifrado novo esquecido aqui aborta, em vez de virar dado
 *     ilegível depois que a chave antiga for destruída.
 *
 * Env: DATABASE_URL, FIELD_ENCRYPTION_KEY_OLD, FIELD_ENCRYPTION_KEY (nova),
 *      AUTH_SECRET e, com STORAGE_DRIVER=s3, as S3_*.
 *
 * Run: npx tsx prisma/rotate-encryption-key.ts [--dry-run]
 *      (depois: npx tsx prisma/backfill-encrypt.ts, p/ o documentHash)
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { DocumentOwnerType } from "@prisma/client";
import { prisma } from "../src/infra/db/prisma";
import { env } from "../src/infra/config/env";
import { FieldCipher } from "../src/infra/crypto/field-cipher";
import { LocalFileStorage } from "../src/infra/storage/local-storage.adapter";
import { S3FileStorage } from "../src/infra/storage/s3-storage.adapter";

const PREFIX = "enc:v1:";
const FILE_MAGIC = Buffer.from("PLENC1\0", "utf8");

/** Tabela → colunas cifradas (nomes MAPEADOS, como estão no Postgres). */
const TARGETS: Record<string, string[]> = {
  customers: [
    "document",
    "rg",
    "driverLicense",
    "addressLine",
    "addressNumber",
    "neighborhood",
    "complement",
    "city",
    "state",
    "zip",
  ],
  users: ["cpf"],
  wallet_methods: ["pixKey"],
  reimbursement_requests: ["pixKey"],
  transfers: ["pixKey"],
  signature_request_signers: ["documentation"],
  questionnaire_sessions: ["draft"],
};

/** Cifradas, mas descartadas em vez de rotacionadas (ver cabeçalho). */
const SKIPPED: Record<string, string[]> = { integrations: ["config"] };

/** Owner types cujos BYTES são cifrados (espelha ENCRYPTED_FILE_OWNERS). */
const ENCRYPTED_FILE_OWNERS: DocumentOwnerType[] = [DocumentOwnerType.COMPANY];

type Outcome = "rotated" | "current" | "plaintext" | "failed";

interface Report {
  rotated: number;
  current: number;
  plaintext: number;
  failed: string[];
}

const emptyReport = (): Report => ({
  rotated: 0,
  current: 0,
  plaintext: 0,
  failed: [],
});

function opens(cipher: FieldCipher, run: (c: FieldCipher) => unknown): boolean {
  try {
    run(cipher);
    return true;
  } catch {
    return false;
  }
}

function rotateValue(
  value: string,
  oldCipher: FieldCipher,
  newCipher: FieldCipher,
): { outcome: Outcome; value?: string } {
  if (!value.startsWith(PREFIX)) return { outcome: "plaintext" };
  if (opens(newCipher, (c) => c.decrypt(value))) return { outcome: "current" };
  try {
    return {
      outcome: "rotated",
      value: newCipher.encrypt(oldCipher.decrypt(value)),
    };
  } catch {
    return { outcome: "failed" };
  }
}

function isEncryptedFile(buf: Buffer): boolean {
  return (
    buf.length >= FILE_MAGIC.length &&
    buf.subarray(0, FILE_MAGIC.length).equals(FILE_MAGIC)
  );
}

function q(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

/** Colunas de texto do schema que guardam `enc:v1:` e não estão mapeadas. */
async function findUnknownEncryptedColumns(): Promise<string[]> {
  const columns = await prisma.$queryRawUnsafe<
    { table_name: string; column_name: string; data_type: string }[]
  >(
    `SELECT table_name, column_name, data_type
       FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND data_type IN ('text', 'character varying', 'jsonb', 'json', 'ARRAY')`,
  );
  const known = new Set(
    Object.entries({ ...TARGETS, ...SKIPPED }).flatMap(([t, cols]) =>
      cols.map((c) => `${t}.${c}`),
    ),
  );
  const unknown: string[] = [];
  for (const { table_name, column_name } of columns) {
    if (known.has(`${table_name}.${column_name}`)) continue;
    const [{ n }] = await prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM ${q(table_name)}
        WHERE ${q(column_name)}::text LIKE '%${PREFIX}%'`,
    );
    if (n > 0) unknown.push(`${table_name}.${column_name} (${n})`);
  }
  return unknown;
}

/** Grava bytes por cima da MESMA chave (o adapter só sabe criar chave nova). */
async function overwriteObject(
  key: string,
  body: Buffer,
  contentType: string,
): Promise<void> {
  if (env.STORAGE_DRIVER === "s3") {
    const client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    });
    await client.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
    return;
  }
  const root = resolve(env.STORAGE_LOCAL_DIR);
  const abs = resolve(root, key);
  if (!abs.startsWith(root + sep)) throw new Error("Invalid storage key");
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, body);
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const oldKey = process.env.FIELD_ENCRYPTION_KEY_OLD ?? "";
  const newKey = env.FIELD_ENCRYPTION_KEY;
  if (!oldKey || !newKey) {
    throw new Error(
      "Defina FIELD_ENCRYPTION_KEY_OLD (antiga) e FIELD_ENCRYPTION_KEY (nova)",
    );
  }
  if (oldKey === newKey) {
    throw new Error("FIELD_ENCRYPTION_KEY_OLD e FIELD_ENCRYPTION_KEY são iguais");
  }
  // O segredo de índice não entra aqui (blind index é do backfill-encrypt).
  const oldCipher = new FieldCipher(oldKey, env.AUTH_SECRET);
  const newCipher = new FieldCipher(newKey, env.AUTH_SECRET);

  const unknown = await findUnknownEncryptedColumns();
  if (unknown.length > 0) {
    throw new Error(
      `Colunas com valor cifrado fora da lista de rotação: ${unknown.join(", ")}. ` +
        "Inclua-as em TARGETS antes de rodar (senão ficam ilegíveis com a chave nova).",
    );
  }

  // 1) Confere tudo antes de escrever qualquer coisa.
  const reports = new Map<string, Report>();
  const updates = new Map<string, { id: string; data: Record<string, string> }[]>();
  for (const [table, cols] of Object.entries(TARGETS)) {
    const report = emptyReport();
    const rows = await prisma.$queryRawUnsafe<Record<string, string | null>[]>(
      `SELECT "id", ${cols.map(q).join(", ")} FROM ${q(table)}`,
    );
    const pending: { id: string; data: Record<string, string> }[] = [];
    for (const row of rows) {
      const data: Record<string, string> = {};
      for (const col of cols) {
        const value = row[col];
        if (value === null || value === undefined) continue;
        const result = rotateValue(value, oldCipher, newCipher);
        if (result.outcome === "failed") report.failed.push(`${row.id}.${col}`);
        else report[result.outcome]++;
        if (result.value !== undefined) data[col] = result.value;
      }
      if (Object.keys(data).length > 0) pending.push({ id: row.id!, data });
    }
    reports.set(table, report);
    updates.set(table, pending);
  }

  const storage =
    env.STORAGE_DRIVER === "s3"
      ? new S3FileStorage({
          endpoint: env.S3_ENDPOINT,
          region: env.S3_REGION,
          bucket: env.S3_BUCKET,
          accessKeyId: env.S3_ACCESS_KEY_ID,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY,
          forcePathStyle: env.S3_FORCE_PATH_STYLE,
          publicBaseUrl: env.STORAGE_PUBLIC_BASE_URL,
        })
      : new LocalFileStorage(env.STORAGE_LOCAL_DIR, env.STORAGE_PUBLIC_BASE_URL);
  const fileReport = emptyReport();
  const missingFiles: string[] = [];
  const fileUpdates: { key: string; body: Buffer; contentType: string }[] = [];
  const docs = await prisma.document.findMany({
    where: { ownerType: { in: ENCRYPTED_FILE_OWNERS } },
    select: { id: true, storageKey: true, contentType: true },
  });
  for (const doc of docs) {
    const bytes = await storage.read(doc.storageKey);
    if (!bytes) {
      missingFiles.push(doc.id);
      continue;
    }
    if (!isEncryptedFile(bytes)) {
      fileReport.plaintext++;
    } else if (opens(newCipher, (c) => c.decryptBytes(bytes))) {
      fileReport.current++;
    } else {
      try {
        const body = newCipher.encryptBytes(oldCipher.decryptBytes(bytes));
        fileUpdates.push({ key: doc.storageKey, body, contentType: doc.contentType });
        fileReport.rotated++;
      } catch {
        fileReport.failed.push(doc.id);
      }
    }
  }
  reports.set("bucket (documentos COMPANY)", fileReport);

  const integrations = await prisma.integration.count();

  const verb = dryRun ? "a rotacionar" : "rotacionados";
  console.log(`[rotate-key] ${dryRun ? "DRY-RUN — nada foi gravado" : "execução"}`);
  for (const [name, r] of reports) {
    console.log(
      `  ${name}: ${verb}=${r.rotated} já na chave nova=${r.current} texto puro=${r.plaintext} falhas=${r.failed.length}`,
    );
  }
  if (missingFiles.length > 0) {
    console.warn(`  arquivos ausentes no bucket (ignorados): ${missingFiles.join(", ")}`);
  }
  if (integrations > 0) {
    console.warn(
      `  integrations: ${integrations} linha(s) com a chave antiga — NÃO rotacionadas; apague e recadastre (DELETE FROM "integrations").`,
    );
  }

  const failures = [...reports].flatMap(([name, r]) =>
    r.failed.map((id) => `${name}: ${id}`),
  );
  if (failures.length > 0) {
    throw new Error(
      `${failures.length} valor(es) não abrem com nenhuma das duas chaves — nada foi gravado:\n  ${failures.join("\n  ")}`,
    );
  }
  if (dryRun) return;

  // 2) Grava: uma transação por tabela.
  for (const [table, pending] of updates) {
    if (pending.length === 0) continue;
    await prisma.$transaction(
      pending.map(({ id, data }) => {
        const cols = Object.keys(data);
        const sets = cols.map((c, i) => `${q(c)} = $${i + 1}`).join(", ");
        return prisma.$executeRawUnsafe(
          `UPDATE ${q(table)} SET ${sets} WHERE "id" = $${cols.length + 1}`,
          ...cols.map((c) => data[c]),
          id,
        );
      }),
    );
  }
  // Arquivo não tem transação; um a um (re-rodar pula os já rotacionados).
  for (const file of fileUpdates) {
    await overwriteObject(file.key, file.body, file.contentType);
  }
  console.log("[rotate-key] concluído — rode de novo com --dry-run para conferir.");
}

main()
  .catch((error) => {
    console.error("[rotate-key] failed:", error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
