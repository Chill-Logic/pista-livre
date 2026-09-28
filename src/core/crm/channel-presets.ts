/**
 * Canais de divulgação → UTMs pré-preenchidos. Quando o staff cria um link e diz
 * "onde vou publicar", escolhe um destes e o source/medium já vêm prontos (o
 * campaign ele nomeia). "outro" deixa tudo manual.
 */
export interface ChannelPreset {
  key: string;
  label: string;
  utmSource: string;
  utmMedium: string;
  /** Destino do short-link: a landing de contato (padrão) ou o questionário. */
  target?: "landing" | "questionnaire";
}

export const CHANNEL_PRESETS: ChannelPreset[] = [
  { key: "instagram_bio", label: "Instagram (bio/story)", utmSource: "instagram", utmMedium: "social" },
  { key: "instagram_ads", label: "Instagram Ads", utmSource: "instagram", utmMedium: "paid_social" },
  { key: "facebook", label: "Facebook", utmSource: "facebook", utmMedium: "social" },
  { key: "meta_ads", label: "Meta Ads (FB/IG)", utmSource: "meta", utmMedium: "paid_social" },
  { key: "google_ads", label: "Google Ads", utmSource: "google", utmMedium: "cpc" },
  { key: "whatsapp", label: "WhatsApp", utmSource: "whatsapp", utmMedium: "message" },
  { key: "tiktok", label: "TikTok", utmSource: "tiktok", utmMedium: "social" },
  { key: "panfleto", label: "Panfleto / offline", utmSource: "offline", utmMedium: "flyer" },
  { key: "indicacao", label: "Indicação", utmSource: "indicacao", utmMedium: "referral" },
  {
    key: "questionario",
    label: "Questionário (qualificação + planos)",
    utmSource: "questionario",
    utmMedium: "message",
    target: "questionnaire",
  },
  { key: "outro", label: "Outro (manual)", utmSource: "", utmMedium: "" },
];

export function channelPreset(key: string): ChannelPreset | undefined {
  return CHANNEL_PRESETS.find((c) => c.key === key);
}

export function channelLabel(key: string): string {
  return channelPreset(key)?.label ?? key;
}

/**
 * Origens de lead criado pelo STAFF (outbound). Vira a atribuição (source/medium)
 * do lead manual, então o funil "por origem" mistura inbound (landing) e outbound.
 */
export const STAFF_LEAD_ORIGINS: ChannelPreset[] = [
  { key: "prospeccao", label: "Prospecção ativa", utmSource: "prospeccao", utmMedium: "outbound" },
  { key: "indicacao", label: "Indicação", utmSource: "indicacao", utmMedium: "referral" },
  { key: "telefone", label: "Ligação recebida", utmSource: "telefone", utmMedium: "inbound" },
  { key: "balcao", label: "Balcão / presencial", utmSource: "balcao", utmMedium: "offline" },
  { key: "whatsapp", label: "WhatsApp direto", utmSource: "whatsapp", utmMedium: "message" },
  { key: "outro", label: "Outro", utmSource: "outro", utmMedium: "manual" },
];

export function staffLeadOrigin(key: string): ChannelPreset | undefined {
  return STAFF_LEAD_ORIGINS.find((o) => o.key === key);
}
