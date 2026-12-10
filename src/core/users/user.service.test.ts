import assert from "node:assert/strict";
import { phoneKeysOf } from "../shared/phone";
import { describe, it } from "node:test";
import type { User } from "./user.entity";
import type { CreateUserData, UpdateUserData, UserRepository } from "./user.repository";
import { UserService } from "./user.service";

const CPF = "529.982.247-25";

function user(over: Partial<User>): User {
  return {
    id: "u1",
    name: "Karina",
    email: "karina@x.com",
    role: "ADMIN",
    cpf: "52998224725",
    phone: null,
    extraPhones: [],
    birthDate: null,
    lastLoginAt: null,
    pwaFirstUsedAt: null,
    pwaLastUsedAt: null,
    pwaInstalledAt: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...over,
  };
}

function setup(initial: User[]) {
  const rows = new Map(initial.map((u) => [u.id, u]));
  const repo = {
    async list() {
      return [...rows.values()];
    },
    async findById(id: string) {
      return rows.get(id) ?? null;
    },
    // The user_phones table: canonical key → owner.
    async phoneOwners(keys: string[]) {
      return [...rows.values()].flatMap((u) =>
        phoneKeysOf(u)
          .filter((k) => keys.includes(k))
          .map((phoneKey) => ({ phoneKey, userId: u.id, name: u.name })),
      );
    },
    async create(data: CreateUserData) {
      const created = user({ id: `u${rows.size + 1}`, ...data, phone: data.phone ?? null, extraPhones: data.extraPhones ?? [] });
      rows.set(created.id, created);
      return created;
    },
    async update(id: string, data: UpdateUserData) {
      const current = rows.get(id) as User;
      const next = { ...current, ...data, phone: data.phone ?? null, extraPhones: data.extraPhones ?? current.extraPhones };
      rows.set(id, next);
      return next;
    },
  } as unknown as UserRepository;
  const hasher = { hash: async (p: string) => `h:${p}`, compare: async () => true };
  return new UserService(repo, hasher);
}

const base = { name: "Karina", email: "karina@x.com", cpf: CPF, birthDate: "", role: "ADMIN" as const };

describe("UserService — outros telefones", () => {
  it("guarda só dígitos, sem repetido e sem o principal", async () => {
    const service = setup([user({ id: "u1", phone: "21993710218" })]);
    const saved = await service.update("u1", {
      ...base,
      phone: "(21) 99371-0218",
      extraPhones: ["(21) 98273-6694", "5521982736694", "21 99371-0218", ""],
    });
    assert.deepEqual(saved.extraPhones, ["21982736694"]);
  });

  it("sem o campo no pedido, mantém os que já estavam", async () => {
    const service = setup([user({ id: "u1", phone: "21993710218", extraPhones: ["21982736694"] })]);
    const saved = await service.update("u1", { ...base, phone: "21993710218" });
    assert.deepEqual(saved.extraPhones, ["21982736694"]);
  });

  it("lista vazia apaga os outros telefones", async () => {
    const service = setup([user({ id: "u1", phone: "21993710218", extraPhones: ["21982736694"] })]);
    const saved = await service.update("u1", { ...base, phone: "21993710218", extraPhones: [] });
    assert.deepEqual(saved.extraPhones, []);
  });

  it("telefone extra que já é de outra pessoa (principal ou extra) é barrado", async () => {
    const service = setup([
      user({ id: "u1", phone: "21993710218" }),
      user({ id: "u2", name: "Leo", email: "leo@x.com", phone: "21988887777", extraPhones: ["21982736694"] }),
    ]);
    await assert.rejects(
      service.update("u1", { ...base, phone: "21993710218", extraPhones: ["21982736694"] }),
      (e: { code?: string; details?: Record<string, string> }) =>
        e.code === "CONFLICT" && /Leo/.test(e.details?.extraPhones ?? ""),
    );
    await assert.rejects(
      service.update("u1", { ...base, phone: "21993710218", extraPhones: ["552188887777"] }),
      (e: { code?: string }) => e.code === "CONFLICT",
    );
  });

  it("telefone principal que é o extra de outra pessoa é barrado, na criação também", async () => {
    const service = setup([user({ id: "u1", phone: "21993710218", extraPhones: ["21982736694"] })]);
    await assert.rejects(
      service.create({ ...base, name: "Loja", email: "loja@x.com", phone: "21982736694", password: "12345678" }),
      (e: { code?: string; details?: Record<string, string> }) =>
        e.code === "CONFLICT" && /Karina/.test(e.details?.phone ?? ""),
    );
  });

  it("telefone extra inválido não passa", async () => {
    const service = setup([user({ id: "u1" })]);
    await assert.rejects(service.update("u1", { ...base, phone: "", extraPhones: ["2199"] }));
  });
});
