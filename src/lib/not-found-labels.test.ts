import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NOT_FOUND_ENTITIES, NotFoundError } from "@/core/shared/errors";
import { NOT_FOUND_LABELS, notFoundLabel } from "./labels";

describe("não encontrado: código no domínio, texto nos rótulos", () => {
  it("todo código tem frase em português", () => {
    for (const e of NOT_FOUND_ENTITIES) assert.match(NOT_FOUND_LABELS[e], /não encontrad[oa]$/, e);
  });

  it("o erro carrega o código; o rótulo vem do catálogo", () => {
    const error = new NotFoundError("Rental", "r1");
    assert.equal(error.entity, "Rental");
    assert.equal(notFoundLabel(error.entity), "Locação não encontrada");
    assert.equal(notFoundLabel("Desconhecido"), "Registro não encontrado");
  });
});
