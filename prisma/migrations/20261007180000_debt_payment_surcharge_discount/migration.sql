-- O pagamento deixa de ser um número só. Parte do que sai do caixa pode não
-- abater dívida nenhuma (multa/juros do atraso), e parte do que abate pode não
-- ter saído do caixa (desconto na quitação). Sem separar, pagar R$ 900 numa
-- parcela de R$ 876,20 por causa de multa fazia o sistema entender que foram
-- R$ 23,80 de amortização — e o saldo caía mais do que devia.
--
-- Aditivo: pagamento antigo fica com 0 nos dois, que é exatamente o que ele
-- significava (tudo o que saiu abateu).
ALTER TABLE "debt_payments" ADD COLUMN "surcharge" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "debt_payments" ADD COLUMN "discount" DECIMAL(10,2) NOT NULL DEFAULT 0;
