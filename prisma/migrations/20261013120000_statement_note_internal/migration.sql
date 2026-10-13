-- Marca de transferência entre as NOSSAS contas (Asaas ↔ Inter) no lançamento
-- do extrato. Nullable: null = ninguém classificou, false = o operador disse
-- que não é interna. Sem default, para não inventar decisão em linha antiga.
ALTER TABLE "statement_notes" ADD COLUMN "internal" BOOLEAN;
