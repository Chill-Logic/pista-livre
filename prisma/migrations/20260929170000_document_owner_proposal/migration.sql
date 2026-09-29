-- Dono de documento para a proposta AVULSA (sem lead): o PDF passa a poder
-- pertencer à própria Proposal. Migration própria: PG não deixa usar o valor
-- novo na mesma transação em que ele é criado.
ALTER TYPE "DocumentOwnerType" ADD VALUE IF NOT EXISTS 'PROPOSAL';
