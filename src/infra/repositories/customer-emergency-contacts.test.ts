import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  emergencyContactsFromJson,
  emergencyContactsWrite,
} from "./customer-emergency-contacts";

describe("contatos de emergência: persistência", () => {
  it("lê a lista e descarta item vazio ou inválido", () => {
    const contacts = emergencyContactsFromJson([
      { name: "Maria", relation: "Mãe", phone: "21999990000", email: null },
      { name: " ", relation: "", phone: null, email: null },
      "lixo",
      null,
      { phone: "21988887777" },
    ]);
    assert.deepEqual(contacts, [
      { name: "Maria", relation: "Mãe", phone: "21999990000", email: null },
      { name: null, relation: null, phone: "21988887777", email: null },
    ]);
  });

  it("lista vazia é nenhum contato (não volta para as colunas antigas)", () => {
    assert.deepEqual(emergencyContactsFromJson([]), []);
    assert.deepEqual(emergencyContactsFromJson(null), []);
  });

  it("grava só a lista, sem espelhar o 1º nas colunas antigas", () => {
    const data = emergencyContactsWrite([
      { name: "Maria", relation: "Mãe", phone: "21999990000", email: "m@x.com" },
    ]);
    assert.deepEqual(Object.keys(data), ["emergencyContacts"]);
    assert.deepEqual(data.emergencyContacts, [
      { name: "Maria", relation: "Mãe", phone: "21999990000", email: "m@x.com" },
    ]);
  });

  it("apagar todos grava lista vazia", () => {
    assert.deepEqual(emergencyContactsWrite([]), { emergencyContacts: [] });
  });
});
