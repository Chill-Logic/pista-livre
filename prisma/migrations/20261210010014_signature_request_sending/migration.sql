-- SENDING: o pedido foi tirado de DRAFT por quem clicou em "Enviar" e a
-- conversa com o provedor (Clicksign) está em andamento. É a trava contra envio
-- duplo (só quem conseguiu DRAFT → SENDING segue); falha do provedor devolve a
-- DRAFT. Valor de enum em migration própria: o Postgres não deixa usar o valor
-- novo na mesma transação — o índice parcial que o usa vem na migration seguinte.
-- Nenhum dado existente muda.
ALTER TYPE "SignatureRequestStatus" ADD VALUE IF NOT EXISTS 'SENDING';
