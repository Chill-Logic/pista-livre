import { test } from "node:test";
import assert from "node:assert/strict";
import { partnerDocumentsContext } from "./partner-documents-context";

const docs = [
  { title: "Contrato", draftId: "d-contrato" },
  { title: "Termo de Reconhecimento de Aporte", draftId: "d-termo" },
];

test("lista o contrato e os termos, marcando o aberto", () => {
  const text = partnerDocumentsContext(docs, "d-termo");
  assert.match(text, /Contrato: rascunho d-contrato\n/);
  assert.match(text, /Termo de Reconhecimento de Aporte: rascunho d-termo \(aberto no editor\)/);
  assert.match(text, /passe o rascunho_id/);
});

test("contrato sem termos não acrescenta nada", () => {
  assert.equal(partnerDocumentsContext(docs.slice(0, 1), "d-contrato"), "");
});
