import { test } from "node:test";
import assert from "node:assert/strict";
import { assessLeads, type QualityLead } from "./lead-quality";
import type { LeadSignal } from "./lead-signal.entity";

let seq = 0;
function lead(over: Partial<QualityLead>): QualityLead {
  seq += 1;
  return {
    id: `l${seq}`,
    name: "Maria Aparecida Souza",
    phone: "(21) 97342-1856",
    email: `maria${seq}@gmail.com`,
    status: "NEW",
    isTest: false,
    workApps: [],
    appsExperience: null,
    reopenedFromId: null,
    customerId: null,
    createdAt: new Date("2026-12-01T12:00:00Z"),
    ...over,
  };
}

function signal(leadId: string, over: Partial<LeadSignal> = {}): LeadSignal {
  return {
    id: `s${leadId}${Math.random()}`,
    leadId,
    event: "LEAD_CREATED",
    channel: "SITE",
    ip: "189.0.0.1",
    network: { country: "BR", asn: 28573, org: "Claro NXT", kind: "ISP" },
    userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile",
    acceptLanguage: "pt-BR",
    client: {
      device: { timezone: "America/Sao_Paulo" },
      behavior: { fillMs: 45000, pointerMoves: 0, touches: 12, fields: { name: { ms: 9000, keys: 20, pastes: 0, autofill: false, deletes: 1 } } },
    },
    visitorId: `v-${leadId}`,
    deviceHash: `d-${leadId}`,
    anonymizedAt: null,
    createdAt: new Date("2026-12-01T12:00:00Z"),
    ...over,
  };
}

function assess(leads: QualityLead[], signals: LeadSignal[] = [], customers: { phone: string | null; email: string | null }[] = []) {
  return assessLeads({ leads, signals, customers });
}
const codes = (q: { flags: { code: string }[] } | undefined) => q?.flags.map((f) => f.code) ?? [];

test("lead normal com sinais bons fica OK", () => {
  const l = lead({});
  const q = assess([l], [signal(l.id)]).get(l.id)!;
  assert.equal(q.level, "OK");
  assert.equal(q.score, 100);
});

test("casos da print: kkkkk / (00) 00000-0000 / na@gmail.com é suspeito", () => {
  const l = lead({ name: "kkkkk", phone: "(00) 00000-0000", email: "na@gmail.com" });
  const q = assess([l]).get(l.id)!;
  assert.equal(q.level, "SUSPECT");
  assert.ok(codes(q).includes("NAME_GIBBERISH"));
  assert.ok(codes(q).includes("PHONE_DDD"));
  assert.ok(codes(q).includes("PHONE_FAKE"));
  assert.ok(codes(q).includes("EMAIL_JUNK"));
});

test("çlklklko / (99) 99999-9999 / nao@gmail.com: DDD 99 existe, mas o número é inventado", () => {
  const l = lead({ name: "çlklklko", phone: "(99) 99999-9999", email: "nao@gmail.com" });
  const c = codes(assess([l]).get(l.id));
  assert.ok(c.includes("NAME_GIBBERISH"));
  assert.ok(c.includes("PHONE_FAKE"));
  assert.ok(!c.includes("PHONE_DDD"));
  assert.ok(c.includes("EMAIL_JUNK"));
});

test("sobrenomes reais com poucas vogais não viram teclado", () => {
  for (const name of ["Thiago Agostinho da Costa Victoria", "Ana Schmidt", "Lucas Krzyzanowski", "José Sá"]) {
    const l = lead({ name });
    assert.ok(!codes(assess([l]).get(l.id)).includes("NAME_GIBBERISH"), name);
  }
});

test("caso Leonardo: cinco leads com o mesmo telefone são duplicados", () => {
  const five = Array.from({ length: 5 }, () =>
    lead({ name: "Leonardo Feliciano crespo", phone: "(21) 98183-5380", email: "leonardofeliciano515@gmail.com" }),
  );
  const result = assess(five);
  for (const l of five) {
    const q = result.get(l.id)!;
    assert.ok(codes(q).includes("DUPLICATE"));
    assert.equal(q.flags.find((f) => f.code === "DUPLICATE")?.detail, "4 outro(s) lead(s)");
    assert.equal(q.level, "ATTENTION");
  }
});

test("retomada (cópia reaberta) não conta como duplicado", () => {
  const a = lead({ status: "LOST" });
  const b = lead({ phone: a.phone, email: a.email, reopenedFromId: a.id });
  assert.ok(!codes(assess([a, b]).get(b.id)).includes("DUPLICATE"));
});

test("respostas contraditórias do questionário (Uber + 'Nao trabalho')", () => {
  const l = lead({ workApps: ["Uber", "Nao trabalho em aplicativo"], appsExperience: "LT_6M" });
  assert.ok(codes(assess([l]).get(l.id)).includes("ANSWERS_CONTRADICT"));
});

test("preenchido em 2 s e sem toque é suspeito", () => {
  const l = lead({});
  const s = signal(l.id, {
    client: { behavior: { fillMs: 2000, pointerMoves: 0, touches: 0, fields: { name: { ms: 500, keys: 0, pastes: 1, autofill: false, deletes: 0 } } } },
  });
  const q = assess([l], [s]).get(l.id)!;
  assert.equal(q.level, "SUSPECT");
  assert.ok(codes(q).includes("FAST_FILL"));
  assert.ok(codes(q).includes("NO_POINTER"));
});

test("robô e datacenter são fortes", () => {
  const l = lead({});
  const s = signal(l.id, {
    userAgent: "Mozilla/5.0 HeadlessChrome/120",
    network: { country: "US", asn: 16509, org: "Amazon.com", kind: "DATACENTER" },
  });
  const c = codes(assess([l], [s]).get(l.id));
  assert.ok(c.includes("AUTOMATION"));
  assert.ok(c.includes("DATACENTER_IP"));
  assert.ok(c.includes("FOREIGN_IP"));
});

test("mesmo aparelho com outro telefone", () => {
  const a = lead({ name: "Pessoa A" });
  const b = lead({ name: "Pessoa B", phone: "(11) 91234-5678" });
  const q = assess([a, b], [signal(a.id), signal(b.id, { deviceHash: `d-${a.id}` })]).get(b.id)!;
  assert.ok(codes(q).includes("SHARED_DEVICE"));
});

test("já é cliente é informação, não desconta", () => {
  const l = lead({});
  const q = assess([l], [signal(l.id)], [{ phone: "21973421856", email: null }]).get(l.id)!;
  assert.ok(codes(q).includes("ALREADY_CUSTOMER"));
  assert.equal(q.score, 100);
});

test("lead sem sinais (antigo) não perde ponto por isso", () => {
  const l = lead({});
  const q = assess([l]).get(l.id)!;
  assert.deepEqual(codes(q), ["NO_SIGNALS"]);
  assert.equal(q.level, "OK");
});
