/**
 * One-off (idempotent) backfill de `SignatureRequest.externalDocumentId`.
 *
 * Pedidos criados ANTES da coluna existir guardam só o id do ENVELOPE. Como o
 * webhook se identifica pelo DOCUMENTO, esses pedidos nunca casam com evento
 * nenhum — ficam SENT para sempre, mesmo depois de assinados. Aqui perguntamos
 * ao provedor quais documentos o envelope tem e preenchemos.
 *
 * Só toca linhas com `externalId` presente e `externalDocumentId` nulo, então
 * rodar de novo é inofensivo.
 *
 * Envelope com MAIS DE UM documento é pulado de propósito: não há como saber a
 * qual deles o pedido se refere (o nome foi copiado do envelope, não do
 * documento). Esses precisam ser revinculados pela tela, que hoje mapeia
 * documento a documento.
 *
 * Run: npm run db:backfill:signature-docs
 */
import { prisma } from "../src/infra/db/prisma";
import { container } from "../src/infra/container";

async function main(): Promise<void> {
  const pending = await prisma.signatureRequest.findMany({
    where: { externalId: { not: null }, externalDocumentId: null },
    select: { id: true, name: true, externalId: true },
  });

  if (pending.length === 0) {
    console.log("Backfill: nada a fazer — nenhum pedido sem externalDocumentId.");
    return;
  }
  console.log(`Backfill: ${pending.length} pedido(s) sem o id do documento.`);

  let filled = 0;
  let ambiguous = 0;
  let missing = 0;

  for (const request of pending) {
    const envelopeId = request.externalId as string;
    let documents: { id: string; filename: string; status: string }[];
    try {
      documents = await container.signatureRequests.listEnvelopeDocuments(
        envelopeId,
      );
    } catch (error) {
      // Envelope apagado no provedor, credencial trocada, provedor fora: não é
      // motivo para derrubar o backfill inteiro.
      console.warn(
        `  ! ${request.name}: não consegui ler o envelope ${envelopeId} — ${
          error instanceof Error ? error.message : error
        }`,
      );
      missing++;
      continue;
    }

    if (documents.length === 0) {
      console.warn(`  ! ${request.name}: envelope sem documentos; pulado.`);
      missing++;
      continue;
    }
    if (documents.length > 1) {
      console.warn(
        `  ! ${request.name}: envelope tem ${documents.length} documentos — ` +
          "não dá para adivinhar qual é. Revincule pela tela.",
      );
      ambiguous++;
      continue;
    }

    await prisma.signatureRequest.update({
      where: { id: request.id },
      data: { externalDocumentId: documents[0].id },
    });
    console.log(`  · ${request.name} → documento ${documents[0].id}`);
    filled++;
  }

  console.log(
    `Backfill: ${filled} preenchido(s), ${ambiguous} ambíguo(s), ${missing} sem leitura.`,
  );
  if (ambiguous > 0) {
    console.log(
      "Os ambíguos seguem sem receber webhook até serem revinculados pela tela.",
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Backfill falhou:", error);
    process.exit(1);
  });
