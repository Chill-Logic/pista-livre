/**
 * The landing's page as the staff editor saves it: Puck's JSON (`root` with
 * the page props, `content` with the blocks). Stored as is; the domain only
 * checks the shape and the size.
 */
export type LandingData = {
  root?: { props?: { title?: string; description?: string } & Record<string, unknown> };
  content: unknown[];
  zones?: Record<string, unknown>;
};

export interface LandingPage {
  id: string;
  companyId: string | null;
  slug: string;
  draftData: LandingData | null;
  draftUpdatedAt: Date | null;
  draftUpdatedByUserId: string | null;
  publishedData: LandingData | null;
  publishedAt: Date | null;
  publishedByUserId: string | null;
}

export interface LandingVersion {
  id: string;
  publishedAt: Date;
  publishedByUserId: string | null;
}

/** The home page's slug (one page for now). */
export const LANDING_HOME = "home";

/** Biggest page accepted (the editor's JSON, images by link). */
export const LANDING_MAX_BYTES = 1024 * 1024;

/** JSON with sorted keys: two equal pages compare equal whatever the order. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** The draft differs from what visitors see. */
export function hasUnpublishedChanges(page: Pick<LandingPage, "draftData" | "publishedData">): boolean {
  if (!page.draftData) return false;
  if (!page.publishedData) return true;
  return stableJson(page.draftData) !== stableJson(page.publishedData);
}
