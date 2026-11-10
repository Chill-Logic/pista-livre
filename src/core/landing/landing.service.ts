import { NotFoundError, ValidationError } from "../shared/errors";
import type { CompanyRepository } from "../companies/company.repository";
import {
  LANDING_HOME,
  LANDING_MAX_BYTES,
  type LandingData,
  type LandingPage,
  type LandingVersion,
} from "./landing.entity";
import type { LandingRepository } from "./landing.repository";

/** The landing page: draft in the editor, a published copy, every publication kept. */
export class LandingService {
  constructor(
    private readonly repo: LandingRepository,
    private readonly companies: CompanyRepository,
  ) {}

  async getHome(): Promise<LandingPage> {
    const company = await this.companies.getCurrent();
    return this.repo.getOrCreate(LANDING_HOME, company?.id ?? null);
  }

  /** What visitors see (null = nothing published yet). */
  async published(): Promise<Pick<LandingPage, "publishedData" | "publishedAt"> | null> {
    const page = await this.repo.findBySlug(LANDING_HOME);
    return page?.publishedData ? page : null;
  }

  async saveDraft(input: unknown, userId: string | null): Promise<LandingPage> {
    const data = parseLandingData(input);
    const page = await this.getHome();
    return this.repo.saveDraft(page.id, data, userId);
  }

  async publish(userId: string | null): Promise<LandingPage> {
    const page = await this.getHome();
    if (!page.draftData) throw new ValidationError("Salve um rascunho antes de publicar");
    return this.repo.publish(page.id, page.draftData, userId);
  }

  async versions(): Promise<LandingVersion[]> {
    const page = await this.getHome();
    return this.repo.listVersions(page.id, 30);
  }

  /** Brings a published version back to the DRAFT (publishing is a separate step). */
  async restoreVersion(versionId: string, userId: string | null): Promise<LandingPage> {
    const page = await this.getHome();
    const version = await this.repo.findVersion(page.id, versionId);
    if (!version) throw new NotFoundError("Versão da landing", versionId);
    return this.repo.saveDraft(page.id, version.data, userId);
  }
}

/** The editor's JSON: an object with a `content` array, up to 1 MB. */
export function parseLandingData(input: unknown): LandingData {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ValidationError("Página inválida", { data: "Envie a página do editor" });
  }
  const data = input as LandingData;
  if (!Array.isArray(data.content)) {
    throw new ValidationError("Página inválida", { data: "A página não tem blocos (content)" });
  }
  if (Buffer.byteLength(JSON.stringify(data), "utf8") > LANDING_MAX_BYTES) {
    throw new ValidationError("A página passa de 1 MB", { data: "Use imagens por link, não embutidas" });
  }
  return data;
}
