import type { Lead } from "./lead.entity";
import { assessLeads, type LeadQuality } from "./lead-quality";
import type {
  ClientSignals,
  LeadSignal,
  LeadSignalChannel,
  LeadSignalEvent,
  LeadSignalRepository,
  NetworkLookup,
} from "./lead-signal.entity";

/** What the server read from the request of a public form. */
export interface RequestSignals {
  ip: string | null;
  userAgent: string | null;
  acceptLanguage: string | null;
}

/**
 * Records the signals of each public submission and assesses lead quality.
 * Recording is BEST EFFORT: a failure here never costs the lead (the form
 * already did its job), it only leaves the lead without the technical sheet.
 */
export class LeadSignalService {
  constructor(
    private readonly signals: LeadSignalRepository,
    private readonly network: NetworkLookup,
    /** Customers' contacts, to say "já é cliente" (plaintext columns). */
    private readonly customerContacts: () => Promise<{ phone: string | null; email: string | null }[]>,
  ) {}

  async record(
    leadId: string | null | undefined,
    event: LeadSignalEvent,
    channel: LeadSignalChannel,
    request: RequestSignals,
    client: ClientSignals | null,
  ): Promise<void> {
    if (!leadId) return;
    try {
      const ip = request.ip && request.ip !== "unknown" ? request.ip.slice(0, 64) : null;
      await this.signals.create({
        leadId,
        event,
        channel,
        ip,
        network: ip ? this.network.lookup(ip) : null,
        userAgent: request.userAgent?.slice(0, 500) ?? null,
        acceptLanguage: request.acceptLanguage?.slice(0, 200) ?? null,
        client,
      });
    } catch (error) {
      console.warn("[lead-signals] não gravou os sinais do lead", leadId, error);
    }
  }

  /** Country/provider of an IP from the local base (null when unknown). */
  lookupNetwork(ip: string) {
    try {
      return this.network.lookup(ip);
    } catch {
      return null;
    }
  }

  /** Signals of these leads (all when omitted), oldest first. */
  list(leadIds?: string[]): Promise<LeadSignal[]> {
    return this.signals.list(leadIds);
  }

  /**
   * Quality of every given lead, judged against ALL of them (duplicates, same
   * device). Pass the signals when the caller already loaded them.
   */
  async assess(all: Lead[], signals?: LeadSignal[]): Promise<Map<string, LeadQuality>> {
    const [loaded, customers] = await Promise.all([
      signals ? Promise.resolve(signals) : this.signals.list(),
      this.customerContacts(),
    ]);
    return assessLeads({ leads: all, signals: loaded, customers });
  }
}
