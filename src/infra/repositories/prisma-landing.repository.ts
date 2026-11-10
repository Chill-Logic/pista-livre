import type { LandingPage as Row, Prisma, PrismaClient } from "@prisma/client";
import type { LandingData, LandingPage, LandingVersion } from "@/core/landing/landing.entity";
import type { LandingRepository } from "@/core/landing/landing.repository";

const asData = (value: Prisma.JsonValue | null): LandingData | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as unknown as LandingData) : null;
const asJson = (data: LandingData) => data as unknown as Prisma.InputJsonValue;

function toEntity(row: Row): LandingPage {
  return {
    id: row.id,
    companyId: row.companyId,
    slug: row.slug,
    draftData: asData(row.draftData),
    draftUpdatedAt: row.draftUpdatedAt,
    draftUpdatedByUserId: row.draftUpdatedByUserId,
    publishedData: asData(row.publishedData),
    publishedAt: row.publishedAt,
    publishedByUserId: row.publishedByUserId,
  };
}

export class PrismaLandingRepository implements LandingRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async getOrCreate(slug: string, companyId: string | null): Promise<LandingPage> {
    const row = await this.prisma.landingPage.upsert({
      where: { slug },
      update: {},
      create: { slug, companyId },
    });
    return toEntity(row);
  }

  async findBySlug(slug: string): Promise<LandingPage | null> {
    const row = await this.prisma.landingPage.findUnique({ where: { slug } });
    return row ? toEntity(row) : null;
  }

  async saveDraft(id: string, data: LandingData, userId: string | null): Promise<LandingPage> {
    const row = await this.prisma.landingPage.update({
      where: { id },
      data: { draftData: asJson(data), draftUpdatedAt: new Date(), draftUpdatedByUserId: userId },
    });
    return toEntity(row);
  }

  async publish(id: string, data: LandingData, userId: string | null): Promise<LandingPage> {
    const now = new Date();
    const [row] = await this.prisma.$transaction([
      this.prisma.landingPage.update({
        where: { id },
        data: { publishedData: asJson(data), publishedAt: now, publishedByUserId: userId },
      }),
      this.prisma.landingPageVersion.create({
        data: { landingPageId: id, data: asJson(data), publishedAt: now, publishedByUserId: userId },
      }),
    ]);
    return toEntity(row);
  }

  async listVersions(id: string, limit: number): Promise<LandingVersion[]> {
    const rows = await this.prisma.landingPageVersion.findMany({
      where: { landingPageId: id },
      orderBy: { publishedAt: "desc" },
      take: limit,
      select: { id: true, publishedAt: true, publishedByUserId: true },
    });
    return rows;
  }

  async findVersion(id: string, versionId: string): Promise<{ data: LandingData } | null> {
    const row = await this.prisma.landingPageVersion.findFirst({ where: { id: versionId, landingPageId: id } });
    const data = row ? asData(row.data) : null;
    return data ? { data } : null;
  }
}
