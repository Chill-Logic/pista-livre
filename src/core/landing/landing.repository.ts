import type { LandingData, LandingPage, LandingVersion } from "./landing.entity";

export interface LandingRepository {
  /** The page by slug, created empty the first time. */
  getOrCreate(slug: string, companyId: string | null): Promise<LandingPage>;
  findBySlug(slug: string): Promise<LandingPage | null>;
  saveDraft(id: string, data: LandingData, userId: string | null): Promise<LandingPage>;
  /** Copies `data` to the published page and records the version, atomically. */
  publish(id: string, data: LandingData, userId: string | null): Promise<LandingPage>;
  listVersions(id: string, limit: number): Promise<LandingVersion[]>;
  findVersion(id: string, versionId: string): Promise<{ data: LandingData } | null>;
}
