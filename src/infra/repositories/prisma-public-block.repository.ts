import type { PrismaClient, PublicBlock as Row } from "@prisma/client";
import type {
  CreatePublicBlockInput,
  PublicBlock,
  PublicBlockKind,
  PublicBlockRepository,
} from "@/core/crm/public-block.entity";

function toEntity(row: Row): PublicBlock {
  return {
    id: row.id,
    kind: row.kind as PublicBlockKind,
    value: row.value,
    reason: row.reason,
    sourceLeadId: row.sourceLeadId,
    createdByUserId: row.createdByUserId,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
  };
}

const activeAt = (now: Date) => ({
  revokedAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});

export class PrismaPublicBlockRepository implements PublicBlockRepository {
  constructor(private readonly db: PrismaClient) {}

  async findActive(keys: { kind: PublicBlockKind; value: string }[], now: Date): Promise<PublicBlock[]> {
    if (!keys.length) return [];
    const rows = await this.db.publicBlock.findMany({
      where: {
        AND: [activeAt(now), { OR: keys.map((k) => ({ kind: k.kind, value: k.value })) }],
      },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async listActive(now: Date): Promise<PublicBlock[]> {
    const rows = await this.db.publicBlock.findMany({
      where: activeAt(now),
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async create(input: CreatePublicBlockInput): Promise<PublicBlock> {
    return toEntity(await this.db.publicBlock.create({ data: input }));
  }

  async revoke(ids: string[], userId: string | null, at: Date): Promise<number> {
    const { count } = await this.db.publicBlock.updateMany({
      where: { id: { in: ids }, revokedAt: null },
      data: { revokedAt: at, revokedByUserId: userId },
    });
    return count;
  }
}
