-- Guarda o id do DOCUMENTO no provedor, não só o do envelope.
--
-- Dois problemas tinham a mesma raiz:
-- 1) o webhook fala do DOCUMENTO (`document.key`), mas só guardávamos o id do
--    ENVELOPE — então o casamento por `externalId` nunca dava match. Nossos
--    envios escapavam pelo `metadata`; envelopes IMPORTADOS (que não têm esse
--    metadata) ficavam SENT para sempre, mesmo assinados;
-- 2) um envelope pode ter N documentos, e o vínculo retroativo amarrava o
--    envelope inteiro a um PDF só — os demais ficavam invisíveis.
ALTER TABLE "signature_requests" ADD COLUMN "externalDocumentId" TEXT;

CREATE INDEX "signature_requests_externalDocumentId_idx"
  ON "signature_requests"("externalDocumentId");
