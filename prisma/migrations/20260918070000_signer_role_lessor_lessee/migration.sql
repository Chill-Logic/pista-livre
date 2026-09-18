-- Papéis reduzidos a dois, e nos termos da locação: LOCADOR e LOCATÁRIO.
--
-- Por que não "contratante/contratado": `contratado` NÃO existe na API do
-- Clicksign (422 "role - não está incluído na lista"). A lista real aceita
-- sign, party, contractor, witness, intervening, guarantor, lessor, lessee e
-- joint_debtor — descoberta sondando o sandbox, porque a doc só cita três.
-- `lessor`/`lessee` são exatamente locador/locatário, então o rótulo que o
-- signatário vê no provedor bate com o que a nossa tela diz.
--
-- O tipo é recriado (em vez de ADD VALUE) para não deixar valor morto no enum.
ALTER TYPE "SignerRole" RENAME TO "SignerRole_old";

CREATE TYPE "SignerRole" AS ENUM ('LESSOR', 'LESSEE');

ALTER TABLE "signature_request_signers"
  ALTER COLUMN "role" DROP DEFAULT,
  ALTER COLUMN "role" TYPE "SignerRole" USING (
    CASE "role"::text
      WHEN 'CONTRACTOR' THEN 'LESSOR'
      ELSE 'LESSEE'   -- SIGN e PARTY eram, na prática, o locatário assinando
    END
  )::"SignerRole",
  ALTER COLUMN "role" SET DEFAULT 'LESSEE';

DROP TYPE "SignerRole_old";
