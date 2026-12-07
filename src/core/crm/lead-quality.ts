import { emailKey, phoneKey } from "./lead.entity";
import type { LeadSignal } from "./lead-signal.entity";

/**
 * Lead quality: signals that a lead is junk (spam, test, keyboard mash) or a
 * duplicate. NEVER blocks anyone — it marks, and the team decides ("Descartar
 * como inválido"). Computed on read from what is stored, so a rule change
 * applies to the old leads too. Pure and tested (lead-quality.test.ts).
 */

export type LeadQualityLevel = "OK" | "ATTENTION" | "SUSPECT";

export interface LeadQualityFlag {
  code: string;
  label: string;
  /** What exactly triggered it (shown on hover / in the technical sheet). */
  detail: string | null;
  /** Points taken from 100. 0 = information only. */
  weight: number;
  /** Alone it already makes the lead suspect. */
  strong: boolean;
}

export interface LeadQuality {
  score: number;
  level: LeadQualityLevel;
  flags: LeadQualityFlag[];
}

/** The lead fields the assessment reads. */
export interface QualityLead {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  status: string;
  isTest: boolean;
  workApps: string[];
  appsExperience: string | null;
  reopenedFromId: string | null;
  customerId: string | null;
  createdAt: Date;
}

export interface QualityContext {
  leads: QualityLead[];
  signals: LeadSignal[];
  /** Customers' contacts (phone/e-mail), to say "já é cliente". */
  customers: { phone: string | null; email: string | null }[];
}

// ---- Phone ----

/** Brazilian area codes (DDD) in use (Anatel). */
const VALID_DDD = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44,
  45, 46, 47, 48, 49, 51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81,
  82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96, 97, 98, 99,
]);

function phoneFlags(phone: string): LeadQualityFlag[] {
  const digits = phoneKey(phone);
  const flags: LeadQualityFlag[] = [];
  if (digits.length < 10 || digits.length > 11) {
    flags.push(flag("PHONE_LENGTH", "Telefone com tamanho errado", `${digits.length} dígitos`, 30, true));
    return flags;
  }
  const ddd = Number(digits.slice(0, 2));
  if (!VALID_DDD.has(ddd)) {
    flags.push(flag("PHONE_DDD", "DDD que não existe", `DDD ${digits.slice(0, 2)}`, 40, true));
  }
  const local = digits.slice(2);
  const distinct = new Set(local).size;
  if (distinct <= 2 || /(\d)\1{5,}/.test(local) || isSequence(local)) {
    flags.push(flag("PHONE_FAKE", "Telefone com cara de inventado", formatLocal(local), 40, true));
  } else if (local.length === 9 && local[0] !== "9") {
    flags.push(flag("PHONE_NOT_MOBILE", "Não parece celular", "Celular tem 9 na frente", 10, false));
  } else if (local.length === 8) {
    flags.push(flag("PHONE_LANDLINE", "Telefone fixo (sem WhatsApp provável)", null, 5, false));
  }
  return flags;
}

function isSequence(local: string): boolean {
  return ["0123456789", "1234567890", "9876543210", "0987654321"].some((seq) =>
    seq.includes(local.slice(-6)),
  );
}

function formatLocal(local: string): string {
  return local.length === 9 ? `${local.slice(0, 5)}-${local.slice(5)}` : `${local.slice(0, 4)}-${local.slice(4)}`;
}

// ---- Name ----

const TEST_WORDS = new Set([
  "teste", "test", "testando", "fulano", "ciclano", "beltrano", "asdf", "xxx", "nada", "nenhum",
  "anonimo", "anonymous", "ninguem", "nao", "sei", "qualquer", "aaa", "abc", "abcd", "user",
]);
const KEYBOARD = ["qwer", "wert", "asdf", "sdfg", "zxcv", "hjkl", "uiop", "jklç", "çlkj", "lkjh", "poiu"];

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function nameFlags(name: string): LeadQualityFlag[] {
  const flags: LeadQualityFlag[] = [];
  const clean = fold(name.trim());
  const tokens = clean.split(/\s+/).filter(Boolean);
  if (/\d/.test(clean)) {
    flags.push(flag("NAME_DIGITS", "Nome com números", name.trim(), 25, false));
  }
  const mash = tokens.find(
    (t) =>
      /(.)\1{2,}/.test(t) ||
      /(..)\1{2,}/.test(t) ||
      (/^(k+|(ha)+h?|(he)+h?|(rs)+)$/.test(t) && t.length >= 3) ||
      KEYBOARD.some((row) => t.includes(row)) ||
      (t.replace(/[^a-zç]/g, "").length >= 4 && !/[aeiouy]/.test(t)),
  );
  if (mash) {
    flags.push(flag("NAME_GIBBERISH", "Nome sem sentido (teclado, risada)", `"${mash}"`, 40, true));
  } else if (tokens.some((t) => TEST_WORDS.has(t.replace(/[^a-zç]/g, "")))) {
    flags.push(flag("NAME_TEST", "Nome de teste", name.trim(), 35, true));
  } else if (tokens.length === 1) {
    flags.push(flag("NAME_SINGLE", "Só o primeiro nome", null, 5, false));
  }
  return flags;
}

// ---- E-mail ----

const JUNK_LOCAL = new Set([
  "na", "nao", "n", "nenhum", "teste", "test", "a", "aa", "aaa", "x", "xx", "xxx", "asd", "asdf",
  "email", "e-mail", "sem", "semEmail", "naotenho", "nao.tenho", "123", "abc", "qualquer",
]);
const DISPOSABLE = new Set([
  "mailinator.com", "yopmail.com", "10minutemail.com", "guerrillamail.com", "tempmail.com",
  "temp-mail.org", "sharklasers.com", "trashmail.com", "maildrop.cc", "getnada.com",
  "dispostable.com", "emailondeck.com", "throwawaymail.com", "mohmal.com", "tempmail.dev",
  "fakeinbox.com", "minuteinbox.com", "mailnesia.com",
]);
const TYPO_DOMAIN: Record<string, string> = {
  "gmial.com": "gmail.com", "gamil.com": "gmail.com", "gmail.co": "gmail.com",
  "gmail.con": "gmail.com", "gmai.com": "gmail.com", "gmail.com.br": "gmail.com",
  "hotmial.com": "hotmail.com", "hotmail.co": "hotmail.com", "hotmail.con": "hotmail.com",
  "hotmai.com": "hotmail.com", "outlok.com": "outlook.com", "outlook.con": "outlook.com",
  "yahoo.con": "yahoo.com", "yaho.com": "yahoo.com", "icloud.con": "icloud.com",
};

function emailFlags(email: string | null): LeadQualityFlag[] {
  const value = emailKey(email);
  if (!value) return [];
  const [local = "", domain = ""] = value.split("@");
  const flags: LeadQualityFlag[] = [];
  if (JUNK_LOCAL.has(local) || local.replace(/[^a-z0-9]/g, "").length <= 2) {
    flags.push(flag("EMAIL_JUNK", "E-mail com cara de inventado", value, 25, false));
  }
  if (DISPOSABLE.has(domain)) {
    flags.push(flag("EMAIL_DISPOSABLE", "E-mail descartável", domain, 30, true));
  }
  if (TYPO_DOMAIN[domain]) {
    flags.push(flag("EMAIL_TYPO", "Domínio do e-mail digitado errado", `${domain} → ${TYPO_DOMAIN[domain]}`, 5, false));
  }
  return flags;
}

// ---- Qualification ----

const NEGATION = /\b(n[aã]o|nenhum|nenhuma|nada|nunca|sem)\b/i;

function qualificationFlags(lead: QualityLead): LeadQualityFlag[] {
  const apps = lead.workApps.filter(Boolean);
  const negated = apps.find((app) => NEGATION.test(app));
  if (negated) {
    return [flag("ANSWERS_CONTRADICT", "Respostas que se contradizem", `Aplicativos: ${apps.join(", ")}`, 20, false)];
  }
  if (lead.appsExperience === "NONE" && apps.length > 0) {
    return [
      flag("ANSWERS_CONTRADICT", "Respostas que se contradizem", `Marcou ${apps.join(", ")} e "ainda não trabalho com aplicativo"`, 20, false),
    ];
  }
  return [];
}

// ---- Browser and network (the signals) ----

const AUTOMATION_UA = /HeadlessChrome|PhantomJS|Puppeteer|Playwright|python-requests|curl\/|axios\/|node-fetch|Go-http-client|bot\b|spider|crawler/i;
const BRAZIL_TIMEZONES = new Set([
  "America/Sao_Paulo", "America/Bahia", "America/Fortaleza", "America/Recife", "America/Maceio",
  "America/Belem", "America/Araguaina", "America/Manaus", "America/Cuiaba", "America/Campo_Grande",
  "America/Porto_Velho", "America/Boa_Vista", "America/Rio_Branco", "America/Eirunepe",
  "America/Santarem", "America/Noronha",
]);

/** The submissions that carry form behavior: the first contact and the documents. */
const FORM_EVENTS = new Set(["LEAD_CREATED", "PRE_REGISTRATION"]);

function signalFlags(signals: LeadSignal[]): LeadQualityFlag[] {
  if (!signals.length) {
    return [flag("NO_SIGNALS", "Sem dados do aparelho", "Entrou antes do rastreio ou pela equipe", 0, false)];
  }
  const flags: LeadQualityFlag[] = [];
  const first = signals.find((s) => FORM_EVENTS.has(s.event)) ?? signals[0];
  const ua = signals.map((s) => s.userAgent ?? "").find((u) => AUTOMATION_UA.test(u));
  if (ua || signals.some((s) => s.client?.device?.webdriver)) {
    flags.push(flag("AUTOMATION", "Enviado por robô/automação", ua ? ua.slice(0, 80) : "navigator.webdriver ligado", 50, true));
  }
  const datacenter = signals.find((s) => s.network?.kind === "DATACENTER");
  if (datacenter) {
    flags.push(
      flag("DATACENTER_IP", "Acesso de servidor/VPN, não de casa ou celular", datacenter.network?.org ?? null, 30, true),
    );
  }
  const foreign = signals.find((s) => s.network?.country && s.network.country !== "BR");
  if (foreign) {
    flags.push(flag("FOREIGN_IP", "Acesso de fora do Brasil", foreign.network?.country ?? null, 20, false));
  }
  const timezone = first.client?.device?.timezone;
  if (timezone && !BRAZIL_TIMEZONES.has(timezone)) {
    flags.push(flag("TIMEZONE", "Aparelho em fuso fora do Brasil", timezone, 10, false));
  }

  const behavior = first.client?.behavior;
  if (behavior?.fillMs != null && behavior.fillMs < 4000) {
    flags.push(
      flag("FAST_FILL", "Formulário preenchido rápido demais", `${(behavior.fillMs / 1000).toFixed(1)} s`, 30, true),
    );
  }
  const fields = Object.values(behavior?.fields ?? {});
  const typed = fields.reduce((sum, f) => sum + f.keys, 0);
  const pasted = fields.filter((f) => f.pastes > 0 || f.autofill).length;
  if (
    behavior &&
    (behavior.pointerMoves ?? 0) === 0 &&
    (behavior.touches ?? 0) === 0 &&
    fields.length > 0
  ) {
    flags.push(flag("NO_POINTER", "Nenhum toque nem movimento de mouse", null, 20, false));
  }
  if (fields.length >= 2 && typed === 0 && pasted === fields.length) {
    flags.push(flag("ALL_PASTED", "Tudo colado ou autocompletado, nada digitado", null, 5, false));
  }
  return flags;
}

// ---- Across leads ----

/** Root of the reopen chain: copies of the same attempt are not duplicates. */
function chainRoot(lead: QualityLead, byId: Map<string, QualityLead>): string {
  let current = lead;
  const seen = new Set<string>();
  while (current.reopenedFromId && byId.has(current.reopenedFromId) && !seen.has(current.id)) {
    seen.add(current.id);
    current = byId.get(current.reopenedFromId)!;
  }
  return current.id;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Assesses every lead of the context at once (indexes built once). */
export function assessLeads(context: QualityContext): Map<string, LeadQuality> {
  const byId = new Map(context.leads.map((l) => [l.id, l]));
  const root = new Map(context.leads.map((l) => [l.id, chainRoot(l, byId)]));
  const index = (key: (l: QualityLead) => string) => {
    const map = new Map<string, QualityLead[]>();
    for (const l of context.leads) {
      const k = key(l);
      if (!k) continue;
      map.set(k, [...(map.get(k) ?? []), l]);
    }
    return map;
  };
  const byPhone = index((l) => {
    const p = phoneKey(l.phone);
    return p.length >= 10 ? p : "";
  });
  const byEmail = index((l) => emailKey(l.email));
  const customerPhones = new Set(context.customers.map((c) => phoneKey(c.phone)).filter((p) => p.length >= 10));
  const customerEmails = new Set(context.customers.map((c) => emailKey(c.email)).filter(Boolean));

  const signalsByLead = new Map<string, LeadSignal[]>();
  const leadsByVisitor = new Map<string, Set<string>>();
  const leadsByIp = new Map<string, { leadId: string; at: number }[]>();
  for (const s of context.signals) {
    signalsByLead.set(s.leadId, [...(signalsByLead.get(s.leadId) ?? []), s]);
    for (const key of [s.visitorId, s.deviceHash].filter((k): k is string => !!k)) {
      leadsByVisitor.set(key, (leadsByVisitor.get(key) ?? new Set()).add(s.leadId));
    }
    if (s.ip && s.event === "LEAD_CREATED") {
      leadsByIp.set(s.ip, [...(leadsByIp.get(s.ip) ?? []), { leadId: s.leadId, at: s.createdAt.getTime() }]);
    }
  }

  const out = new Map<string, LeadQuality>();
  for (const lead of context.leads) {
    const sameChain = (other: QualityLead) => root.get(other.id) === root.get(lead.id);
    const others = (list: QualityLead[] | undefined) =>
      (list ?? []).filter((o) => o.id !== lead.id && !sameChain(o) && o.isTest === lead.isTest);
    const signals = signalsByLead.get(lead.id) ?? [];
    const flags = [
      ...nameFlags(lead.name),
      ...phoneFlags(lead.phone),
      ...emailFlags(lead.email),
      ...qualificationFlags(lead),
      ...signalFlags(signals),
    ];

    const duplicates = new Set([
      ...others(byPhone.get(phoneKey(lead.phone))),
      ...others(byEmail.get(emailKey(lead.email))),
    ]);
    if (duplicates.size) {
      flags.push(
        flag(
          "DUPLICATE",
          "Mesmo telefone ou e-mail de outro lead",
          `${duplicates.size} outro(s) lead(s)`,
          25,
          false,
        ),
      );
    }
    if (
      !lead.customerId &&
      (customerPhones.has(phoneKey(lead.phone)) || customerEmails.has(emailKey(lead.email)))
    ) {
      flags.push(flag("ALREADY_CUSTOMER", "Já é cliente", "Mesmo telefone ou e-mail de um cliente", 0, false));
    }

    const devices = new Set<string>();
    for (const s of signals) {
      for (const key of [s.visitorId, s.deviceHash]) {
        for (const id of key ? (leadsByVisitor.get(key) ?? []) : []) devices.add(id);
      }
    }
    const otherPeople = [...devices]
      .map((id) => byId.get(id))
      .filter((o): o is QualityLead => !!o && o.id !== lead.id && !sameChain(o) && !duplicates.has(o))
      .filter((o) => phoneKey(o.phone) !== phoneKey(lead.phone));
    if (otherPeople.length) {
      flags.push(
        flag(
          "SHARED_DEVICE",
          "Mesmo aparelho de outro lead com outro telefone",
          otherPeople.map((o) => o.name).slice(0, 3).join(", "),
          20,
          false,
        ),
      );
    }

    const created = signals.find((s) => s.event === "LEAD_CREATED");
    if (created?.ip) {
      const near = (leadsByIp.get(created.ip) ?? []).filter(
        (x) => Math.abs(x.at - created.createdAt.getTime()) <= DAY_MS,
      );
      if (new Set(near.map((x) => x.leadId)).size >= 3) {
        flags.push(flag("IP_BURST", "Vários leads da mesma internet no mesmo dia", `${near.length} em 24 h`, 15, false));
      }
    }

    out.set(lead.id, summarize(flags));
  }
  return out;
}

function summarize(flags: LeadQualityFlag[]): LeadQuality {
  const score = Math.max(0, 100 - flags.reduce((sum, f) => sum + f.weight, 0));
  const level: LeadQualityLevel =
    flags.some((f) => f.strong) || score < 50 ? "SUSPECT" : score < 80 ? "ATTENTION" : "OK";
  return { score, level, flags: [...flags].sort((a, b) => b.weight - a.weight) };
}

function flag(code: string, label: string, detail: string | null, weight: number, strong: boolean): LeadQualityFlag {
  return { code, label, detail, weight, strong };
}
