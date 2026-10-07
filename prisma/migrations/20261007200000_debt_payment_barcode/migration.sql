-- O código de barras do boleto que foi pago. É a identidade do papel: guardá-lo
-- é o que permite dizer "este boleto já foi pago em dd/mm" quando alguém colar o
-- mesmo código de novo — pagar duas vezes a mesma parcela é o erro que o sistema
-- existe para evitar.
--
-- Guardado na forma canônica de 44 dígitos (a linha digitável de 47 e o código
-- de barras são o MESMO boleto escrito de dois jeitos; comparar o texto cru
-- deixaria o duplicado passar).
ALTER TABLE "debt_payments" ADD COLUMN "barcode" TEXT;

-- Índice simples, não único: a unicidade é checada no serviço, com mensagem que
-- diz QUANDO e QUANTO foi pago. Um erro de constraint não ensina nada a quem
-- está com o boleto na mão.
CREATE INDEX "debt_payments_barcode_idx" ON "debt_payments"("barcode");
