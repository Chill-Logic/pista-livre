-- O pedido em SENDING também OCUPA o documento: sem isso, durante o envio
-- outro rascunho poderia ser criado para o mesmo PDF e virar um segundo
-- envelope. Recria o índice parcial com SENDING junto de DRAFT/SENT (tem que
-- casar com LIVE_SIGNATURE_STATUSES em signature-request.entity.ts).
-- Dado existente: nenhuma linha está em SENDING (valor novo), então o conjunto
-- que o índice cobre não muda e a recriação não pode falhar por duplicata.
DROP INDEX IF EXISTS "signature_requests_document_live_idx";

CREATE UNIQUE INDEX "signature_requests_document_live_idx"
    ON "signature_requests"("documentId")
    WHERE "status" IN ('DRAFT', 'SENDING', 'SENT');
