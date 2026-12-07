import type { Lead } from "@/core/crm/lead.entity";
import { emailKey, phoneKey } from "@/core/crm/lead.entity";
import type { LeadQuality } from "@/core/crm/lead-quality";
import type { LeadSignal } from "@/core/crm/lead-signal.entity";

/** The quality as the CRM shows it (badge + reasons). */
export function toQualityDto(quality: LeadQuality | undefined) {
  if (!quality) return null;
  return {
    score: quality.score,
    level: quality.level,
    flags: quality.flags.map((f) => ({
      code: f.code,
      label: f.label,
      detail: f.detail,
      weight: f.weight,
      strong: f.strong,
    })),
  };
}

const ENTRY_LABEL: Record<string, string> = {
  SITE: "Site (quero alugar / questionário)",
  PRE_REGISTRATION: "Pré-cadastro",
  LEGACY_FORM: "Formulário antigo do site",
  STAFF: "Cadastrado pela equipe",
  REOPEN: "Retomada de um lead anterior",
  SANDBOX: "Simulação (lead de teste)",
  UNKNOWN: "Desconhecida (entrou antes do rastreio)",
};

const EVENT_LABEL: Record<string, string> = {
  LEAD_CREATED: "Primeiro contato",
  QUALIFICATION: "Respondeu o perfil",
  REGISTRATION: "Enviou o cadastro",
  PRE_REGISTRATION: "Enviou o pré-cadastro",
};

/** Which door the lead came through. */
function entryChannel(lead: Lead, signals: LeadSignal[]): string {
  if (signals[0]?.channel) return signals[0].channel;
  if (lead.reopenedFromId) return "REOPEN";
  if (lead.first.referrer === "manual") return "STAFF";
  if (lead.isTest) return "SANDBOX";
  return "UNKNOWN";
}

/** "Chrome 120 · Android 14" — enough for a person to read; the raw UA goes along. */
export function describeUserAgent(ua: string | null): string | null {
  if (!ua) return null;
  const names: Record<string, string> = {
    Edg: "Edge", OPR: "Opera", CriOS: "Chrome", FxiOS: "Firefox", SamsungBrowser: "Samsung Internet",
  };
  const match = ua.match(/(SamsungBrowser|Edg|OPR|Firefox|CriOS|FxiOS)\/(\d+)/) ?? ua.match(/(Chrome)\/(\d+)/);
  const safari = !match && /Safari\//.test(ua) ? ua.match(/Version\/(\d+)/) : null;
  const browser = match ? [match[0], match[1], match[2]] : safari ? [safari[0], "Safari", safari[1]] : null;
  const os =
    ua.match(/Android (\d+(?:\.\d+)?)/)?.[0] ??
    ua.match(/iPhone OS (\d+)_(\d+)/)?.slice(1, 3).join(".").replace(/^/, "iOS ") ??
    ua.match(/Windows NT (\d+\.\d+)/)?.[0].replace("Windows NT 10.0", "Windows 10/11") ??
    (ua.includes("Mac OS X") ? "macOS" : ua.includes("Linux") ? "Linux" : null);
  const name = browser ? `${names[browser[1]] ?? browser[1]} ${browser[2] ?? ""}`.trim() : null;
  return [name, os].filter(Boolean).join(" · ") || ua.slice(0, 60);
}

/**
 * The technical sheet: where the lead came from, network, device, how the
 * forms were filled, and other leads tied to it (same device, same internet,
 * same phone/e-mail). Staff only.
 */
export function technicalSheet(
  lead: Lead,
  signals: LeadSignal[],
  all: Lead[],
  allSignals: LeadSignal[],
  quality: Map<string, LeadQuality>,
) {
  const keys = new Set(
    signals.flatMap((s) => [s.visitorId, s.deviceHash]).filter((k): k is string => !!k),
  );
  const ips = new Set(signals.map((s) => s.ip).filter((ip): ip is string => !!ip));
  const reasons = new Map<string, Set<string>>();
  const add = (id: string, why: string) => {
    if (id === lead.id) return;
    reasons.set(id, (reasons.get(id) ?? new Set()).add(why));
  };
  for (const s of allSignals) {
    if ((s.visitorId && keys.has(s.visitorId)) || (s.deviceHash && keys.has(s.deviceHash))) {
      add(s.leadId, "Mesmo aparelho");
    }
    if (s.ip && ips.has(s.ip)) add(s.leadId, "Mesma internet (IP)");
  }
  const phone = phoneKey(lead.phone);
  const email = emailKey(lead.email);
  for (const other of all) {
    if (phone.length >= 10 && phoneKey(other.phone) === phone) add(other.id, "Mesmo telefone");
    if (email && emailKey(other.email) === email) add(other.id, "Mesmo e-mail");
  }
  const byId = new Map(all.map((l) => [l.id, l]));
  const linked = [...reasons.entries()]
    .map(([id, why]) => ({ lead: byId.get(id), why: [...why] }))
    .filter((x): x is { lead: Lead; why: string[] } => !!x.lead)
    .sort((a, b) => b.lead.createdAt.getTime() - a.lead.createdAt.getTime())
    .slice(0, 20)
    .map(({ lead: l, why }) => ({
      id: l.id,
      name: l.name,
      phone: l.phone,
      status: l.status,
      isTest: l.isTest,
      createdAt: l.createdAt,
      reasons: why,
      qualityLevel: quality.get(l.id)?.level ?? null,
    }));

  const channel = entryChannel(lead, signals);
  return {
    entryChannel: { code: channel, label: ENTRY_LABEL[channel] ?? channel },
    events: signals.map((s) => ({
      id: s.id,
      event: s.event,
      eventLabel: EVENT_LABEL[s.event] ?? s.event,
      createdAt: s.createdAt,
      anonymized: !!s.anonymizedAt,
      ip: s.ip,
      network: s.network,
      browser: describeUserAgent(s.userAgent),
      userAgent: s.userAgent,
      acceptLanguage: s.acceptLanguage,
      visitorId: s.visitorId,
      deviceHash: s.deviceHash,
      device: s.client?.device ?? null,
      behavior: s.client?.behavior ?? null,
      visit: s.client?.visit ?? null,
    })),
    linked,
    /** Required by the DB-IP "lite" license (CC BY 4.0). */
    networkSource: "País e provedor pelo IP: DB-IP.com (base local)",
  };
}
