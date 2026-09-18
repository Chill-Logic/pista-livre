-- Expõe TODOS os papéis que o Clicksign aceita, não só locador/locatário.
--
-- A lista veio de sondagem no sandbox (2026-09-18), porque a doc cita apenas
-- três: sign, party, contractor, witness, intervening, guarantor, lessor,
-- lessee, joint_debtor. `ratifier` e `contratado` NÃO existem (422 "role - não
-- está incluído na lista").
--
-- Aditivo: ADD VALUE só acrescenta, e nenhum valor novo é USADO nesta migration
-- (o Postgres não permite usar valor de enum recém-criado na mesma transação).
ALTER TYPE "SignerRole" ADD VALUE IF NOT EXISTS 'SIGN';
ALTER TYPE "SignerRole" ADD VALUE IF NOT EXISTS 'PARTY';
ALTER TYPE "SignerRole" ADD VALUE IF NOT EXISTS 'CONTRACTOR';
ALTER TYPE "SignerRole" ADD VALUE IF NOT EXISTS 'WITNESS';
ALTER TYPE "SignerRole" ADD VALUE IF NOT EXISTS 'INTERVENING';
ALTER TYPE "SignerRole" ADD VALUE IF NOT EXISTS 'GUARANTOR';
ALTER TYPE "SignerRole" ADD VALUE IF NOT EXISTS 'JOINT_DEBTOR';
