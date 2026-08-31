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
  { key: "outro", label: "Outro (manual)", utmSource: "", utmMedium: "" },
];

export function channelPreset(key: string): ChannelPreset | undefined {
  return CHANNEL_PRESETS.find((c) => c.key === key);
}

export function channelLabel(key: string): string {
  return channelPreset(key)?.label ?? key;
}
