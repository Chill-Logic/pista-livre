-- Contatos de emergência viram LISTA (até 5). O contato único de hoje vira o
-- primeiro da lista; as colunas antigas ficam (espelho do 1º, para rollback).
ALTER TABLE "customers" ADD COLUMN "emergencyContacts" JSONB NOT NULL DEFAULT '[]';

UPDATE "customers"
SET "emergencyContacts" = jsonb_build_array(jsonb_build_object(
  'name', "emergencyContactName",
  'relation', "emergencyContactRelation",
  'phone', "emergencyContactPhone",
  'email', "emergencyContactEmail"
))
WHERE COALESCE("emergencyContactName", "emergencyContactRelation", "emergencyContactPhone", "emergencyContactEmail") IS NOT NULL;
