-- Um canal só por signatário. O método de AUTENTICAÇÃO passa a ser derivado do
-- canal do convite: convidar por e-mail e autenticar por WhatsApp não é um caso
-- real, e oferecer a combinação só criava chance de configurar errado.
--
-- A coluna sai em vez de ficar sem leitor (o `auth` do port continua existindo,
-- porque o provedor exige um requisito de autenticação — mas quem o determina
-- agora é o domínio, a partir de `notify`).
ALTER TABLE "signature_request_signers" DROP COLUMN "auth";
