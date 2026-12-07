import { test } from "node:test";
import assert from "node:assert/strict";
import { phoneKey, sameContact, samePerson } from "./lead.entity";

const leonardo = {
  name: "Leonardo Feliciano crespo",
  phone: "(21) 98183-5380",
  email: "leonardofeliciano515@gmail.com",
};

test("telefone com DDI 55 e com máscara vira a mesma chave", () => {
  assert.equal(phoneKey("+55 (21) 98183-5380"), "21981835380");
  assert.equal(phoneKey("21981835380"), "21981835380");
});

test("caso de 28/11: mesma pessoa preenchendo de novo é reconhecida", () => {
  assert.ok(samePerson({ ...leonardo }, leonardo));
  assert.ok(samePerson({ ...leonardo, name: "leonardo feliciano", email: null }, leonardo));
});

test("acento e caixa no primeiro nome não atrapalham", () => {
  assert.ok(samePerson({ name: "JOÃO Silva", phone: "11999990000", email: null }, {
    name: "Joao S.",
    phone: "(11) 99999-0000",
    email: null,
  }));
});

test("mesmo telefone com outro nome NÃO reaproveita (não expõe dados de outra pessoa)", () => {
  assert.equal(samePerson({ ...leonardo, name: "Marcos" }, leonardo), false);
  assert.ok(sameContact({ phone: leonardo.phone, email: null }, leonardo));
});

test("e-mail igual com telefone diferente é o mesmo contato", () => {
  assert.ok(samePerson({ ...leonardo, phone: "11911112222" }, leonardo));
});

test("telefone curto demais não casa sozinho", () => {
  assert.equal(sameContact({ phone: "123", email: null }, { phone: "123", email: null }), false);
});
