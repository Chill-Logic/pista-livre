-- Fim do `Financing` legado: o financiamento do veículo virou `Debt`
-- (com credor, plano de parcelas, pagamentos, anexos e saldo derivado).
-- Esta tabela era só três números digitados e já não é lida por ninguém.
--
-- A tabela só cai se estiver VAZIA. Se ainda houver financiamento legado em
-- algum veículo, a migration FALHA dizendo isso, em vez de apagar em silêncio
-- um custo que ninguém recadastrou — e o custo some da projeção junto.
-- Recuperação: recadastre os que sobraram como dívida, marque esta migration
-- como revertida (`npm run db:resolve 20261007170000_drop_legacy_financings`)
-- e faça o redeploy.
DO $$
DECLARE
  leftovers INT;
BEGIN
  SELECT COUNT(*) INTO leftovers FROM "financings";
  IF leftovers > 0 THEN
    RAISE EXCEPTION
      'Ainda há % financiamento(s) legado(s) cadastrado(s). Recadastre-os como dívida do veículo antes de aplicar esta migration.', leftovers;
  END IF;
END $$;

DROP TABLE "financings";
