-- De onde veio o pedido. Muda o que é seguro fazer com ele:
--
-- SYSTEM   = o envelope foi criado por nós. Apagar só aqui deixaria um envelope
--            vivo no Clicksign sem dono do nosso lado.
-- IMPORTED = o envelope já existia lá (vínculo retroativo). Desvincular é
--            legítimo: o envelope segue a vida dele, nós só soltamos o elo.
--
-- Default SYSTEM porque é o caso da esmagadora maioria e o mais conservador
-- (a UI avisa mais alto ao desvincular um SYSTEM).
CREATE TYPE "SignatureRequestSource" AS ENUM ('SYSTEM', 'IMPORTED');

ALTER TABLE "signature_requests"
  ADD COLUMN "source" "SignatureRequestSource" NOT NULL DEFAULT 'SYSTEM';
