/**
 * Signals of a public form submission (anti-fraud / lead quality). What the
 * server sees (IP, network, browser) plus what the browser tells WITHOUT asking
 * for any permission (device, timezone, how the form was filled). Legal basis:
 * fraud prevention (LGPD art. 7º IX / 11 II "g"); raw data is anonymized after
 * the retention period.
 */

export const LEAD_SIGNAL_EVENTS = [
  "LEAD_CREATED",
  "QUALIFICATION",
  "REGISTRATION",
  "PRE_REGISTRATION",
] as const;
export type LeadSignalEvent = (typeof LEAD_SIGNAL_EVENTS)[number];

/** Which public door the submission came through. */
export const LEAD_SIGNAL_CHANNELS = ["SITE", "PRE_REGISTRATION", "LEGACY_FORM"] as const;
export type LeadSignalChannel = (typeof LEAD_SIGNAL_CHANNELS)[number];

export type NetworkKind = "ISP" | "DATACENTER" | "LOCAL" | "UNKNOWN";

/** What the local IP database says about the address (no external call). */
export interface NetworkInfo {
  country: string | null;
  asn: number | null;
  org: string | null;
  kind: NetworkKind;
}

/** The device as the browser describes it (all readable without permission). */
export interface ClientDevice {
  timezone?: string | null;
  languages?: string[];
  screen?: string | null;
  viewport?: string | null;
  pixelRatio?: number | null;
  cores?: number | null;
  memoryGb?: number | null;
  touchPoints?: number | null;
  platform?: string | null;
  model?: string | null;
  platformVersion?: string | null;
  mobile?: boolean | null;
  connection?: string | null;
  gpu?: string | null;
  webdriver?: boolean | null;
}

/** How one field was filled. */
export interface FieldBehavior {
  ms: number;
  keys: number;
  pastes: number;
  autofill: boolean;
  deletes: number;
}

/** How the form was filled. */
export interface ClientBehavior {
  /** From the first interaction with the form to the submit. */
  fillMs?: number | null;
  /** From the page load to the first interaction. */
  firstInteractionMs?: number | null;
  pointerMoves?: number | null;
  touches?: number | null;
  focusChanges?: number | null;
  scrollDepth?: number | null;
  fields?: Record<string, FieldBehavior>;
}

/** The visitor's history on our site (first-party storage). */
export interface ClientVisit {
  firstVisitAt?: string | null;
  visits?: number | null;
  pagesSeen?: number | null;
}

export interface ClientSignals {
  visitorId?: string | null;
  deviceHash?: string | null;
  device?: ClientDevice;
  behavior?: ClientBehavior;
  visit?: ClientVisit;
}

export interface LeadSignal {
  id: string;
  leadId: string;
  event: string;
  channel: string | null;
  ip: string | null;
  network: NetworkInfo | null;
  userAgent: string | null;
  acceptLanguage: string | null;
  client: ClientSignals | null;
  visitorId: string | null;
  deviceHash: string | null;
  anonymizedAt: Date | null;
  createdAt: Date;
}

export interface CreateLeadSignalInput {
  leadId: string;
  event: LeadSignalEvent;
  channel: LeadSignalChannel;
  ip: string | null;
  network: NetworkInfo | null;
  userAgent: string | null;
  acceptLanguage: string | null;
  client: ClientSignals | null;
}

export interface LeadSignalRepository {
  create(data: CreateLeadSignalInput): Promise<LeadSignal>;
  /** Signals of these leads (all leads when omitted), oldest first. */
  list(leadIds?: string[]): Promise<LeadSignal[]>;
}

/** Port: IP → network, answered from a local database (never an external call). */
export interface NetworkLookup {
  lookup(ip: string): NetworkInfo | null;
}
