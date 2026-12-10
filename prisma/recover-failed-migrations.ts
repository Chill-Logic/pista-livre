/**
 * Destrava migrations que FALHARAM ao aplicar (Prisma P3018). Enquanto existe
 * uma linha falha em `_prisma_migrations`, o `migrate deploy` se recusa a rodar
 * qualquer migration nova — o boot fica em loop de erro e não dá pra chegar no
 * banco de fora (a URL da Railway só resolve dentro da rede dela). Este script
 * faz o mesmo que `prisma migrate resolve --rolled-back <nome>`: marca a
 * tentativa como revertida para o Prisma reaplicar o arquivo (já corrigido).
 *
 * NÃO roda mais no boot (saiu do `railway.json`/`Dockerfile` em 2026-12: a única
 * entrada, de setembro, já tinha virado no-op). Uso manual, quando acontecer:
 *   1. corrija o SQL da migration que falhou;
 *   2. ponha o nome dela em `ROLL_BACK` abaixo;
 *   3. rode `npm run db:recover` com o DATABASE_URL do ambiente afetado (ou,
 *      se o banco só é alcançável de dentro da Railway, devolva temporariamente
 *      `node --import tsx prisma/recover-failed-migrations.ts && ` ao começo do
 *      startCommand, faça o deploy e tire de novo);
 *   4. esvazie a lista depois que o deploy passar.
 *
 * ⚠️ Só liste aqui migration que falhou SEM aplicar nada — statement único, ou
 * qualquer script que o Postgres reverteu inteiro na transação. Se ela aplicou
 * parte do trabalho, reaplicar do zero pode quebrar de novo (aí o caminho é
 * corrigir o estado do banco na mão).
 *
 * Idempotente: só toca linha que está falha (`finished_at IS NULL`), então vira
 * no-op assim que o deploy passa. Entradas podem ser removidas depois disso.
 *
 * Run: npm run db:recover
 */
import { prisma } from "../src/infra/db/prisma";

/** Migrations que falharam sem aplicar nada (ver aviso acima). */
const ROLL_BACK: string[] = [
  // Vazia de propósito. Ex.: "20260904120000_customer_birth_date" (ALTER TABLE
  // com o nome do model em vez do mapeado — statement único, não aplicou nada).
];

async function main(): Promise<void> {
  if (ROLL_BACK.length === 0) return;

  // Banco novo (primeiro deploy) ainda não tem a tabela de controle.
  const [{ present }] = await prisma.$queryRaw<{ present: boolean }[]>`
    SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS present
  `;
  if (!present) return;

  for (const name of ROLL_BACK) {
    const rows = await prisma.$executeRaw`
      UPDATE "_prisma_migrations"
         SET "rolled_back_at" = now()
       WHERE "migration_name" = ${name}
         AND "finished_at" IS NULL
         AND "rolled_back_at" IS NULL
    `;
    if (rows > 0) {
      console.log(`[recover] ${name}: marcada como revertida (será reaplicada)`);
    }
  }
}

main()
  .catch((error) => {
    console.error("[recover] falhou:", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
