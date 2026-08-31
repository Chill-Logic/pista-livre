export interface CampaignLink {
  id: string;
  code: string;
  label: string;
  channel: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string | null;
  utmContent: string | null;
  active: boolean;
  isTest: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCampaignLinkInput {
  label: string;
  channel: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm?: string | null;
  utmContent?: string | null;
  isTest?: boolean;
}
