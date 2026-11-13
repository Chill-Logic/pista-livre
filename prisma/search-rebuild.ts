/**
 * `npm run db:search:rebuild` — brings the universal search index up to date
 * (idempotent: only changed rows are written) after extracting every pending
 * PDF text. The server does the same every 5 minutes; this is for backfill
 * and repair by hand.
 */
import { container } from "../src/infra/container";
import { prisma } from "../src/infra/db/prisma";

async function main() {
  let pdfs = 0;
  for (let batch = await container.documentTexts.run(); batch > 0; batch = await container.documentTexts.run()) {
    pdfs += batch;
  }
  const result = await container.searchIndex.sync();
  console.log(`[search] pdfs=${pdfs} written=${result.written} removed=${result.removed} total=${result.total} ${result.ms}ms`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
