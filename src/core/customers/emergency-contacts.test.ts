import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCustomerSchema } from "./customer.dto";
import { emergencyContactEmails } from "./customer.entity";

const base = {
  name: "Fulano de Tal",
  email: "fulano@exemplo.com",
  phone: "(21) 98765-4321",
  document: "529.982.247-25",
};

describe("contatos de emergência (lista)", () => {
  it("aceita vários e descarta a linha vazia", () => {
    const data = createCustomerSchema.parse({
      ...base,
      emergencyContacts: [
        { name: "Maria", relation: "Mãe", phone: "(21) 99999-0000", email: "MARIA@exemplo.com" },
        { name: "", relation: "", phone: "", email: "" },
        { name: "João", phone: "21988887777" },
      ],
    });
    assert.equal(data.emergencyContacts.length, 2);
    assert.equal(data.emergencyContacts[0].email, "maria@exemplo.com");
    assert.equal(data.emergencyContacts[1].relation, null);
  });

  it("sem lista = nenhum contato", () => {
    assert.deepEqual(createCustomerSchema.parse(base).emergencyContacts, []);
  });

  it("telefone ou e-mail inválido barra, com a mensagem de sempre", () => {
    const r = createCustomerSchema.safeParse({ ...base, emergencyContacts: [{ name: "X", email: "sem-arroba" }] });
    assert.equal(r.success, false);
    assert.match(JSON.stringify(r.error?.issues), /E-mail do contato de emergência inválido/);
  });

  it("no máximo 5", () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ name: `Contato ${i}` }));
    const r = createCustomerSchema.safeParse({ ...base, emergencyContacts: six });
    assert.equal(r.success, false);
    assert.match(JSON.stringify(r.error?.issues), /Até 5 contatos/);
  });

  it("e-mails para o Asaas: todos, sem repetir", () => {
    assert.deepEqual(
      emergencyContactEmails([
        { name: "A", relation: null, phone: null, email: "a@x.com" },
        { name: "B", relation: null, phone: null, email: null },
        { name: "C", relation: null, phone: null, email: "A@x.com" },
        { name: "D", relation: null, phone: null, email: "d@x.com" },
      ]),
      ["a@x.com", "d@x.com"],
    );
  });
});
