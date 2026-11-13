import { Prisma, type PrismaClient } from "@prisma/client";
import {
  isSearchEntityType,
  type SearchDetail,
  type SearchEntityType,
  type SearchHit,
} from "@/core/search/search-entry";
import { foldText } from "@/core/search/search-text";
import type { SearchIndexStore, SearchQueryScope, StoredSearchEntry } from "@/core/search/search.ports";

/** Typo tolerance: how close (0–1) a query must be to a record's words. */
const SIMILARITY_MIN = 0.45;
/** Body kept in the trigram column (a PDF's 20 pages stay in `tsv` only). */
const TRGM_BODY_CHARS = 2000;

interface Row {
  entityType: string;
  entityId: string;
  title: string;
  subtitle: string | null;
  body: string | null;
  targetType: string;
  targetId: string | null;
  boost: number;
  occurredAt: Date | null;
  details: unknown;
  score: number | null;
}

const COLUMNS = Prisma.sql`"entityType", "entityId", "title", "subtitle", "body", "targetType", "targetId", "boost", "occurredAt", "details"`;

function typesFilter(types?: SearchEntityType[]): Prisma.Sql {
  return types?.length ? Prisma.sql`AND "entityType" = ANY(${types}::text[])` : Prisma.empty;
}

function toHit(row: Row): SearchHit | null {
  if (!isSearchEntityType(row.entityType)) return null;
  return {
    entityType: row.entityType,
    entityId: row.entityId,
    title: row.title,
    subtitle: row.subtitle,
    body: row.body,
    targetType: row.targetType,
    targetId: row.targetId,
    boost: row.boost,
    occurredAt: row.occurredAt,
    details: Array.isArray(row.details) ? (row.details as SearchDetail[]) : [],
    score: Number(row.score ?? 1),
    match: "text",
  };
}

const hits = (rows: Row[]) => rows.map(toHit).filter((h): h is SearchHit => h !== null);

/** `joao silv` → `joao:* & silv:*` (only letters/digits reach to_tsquery). */
function prefixQuery(tokens: string[]): string | null {
  const parts = tokens
    .flatMap((t) => t.split(/[^a-z0-9]+/))
    .filter((t) => t.length > 0)
    .map((t) => `${t}:*`);
  return parts.length ? parts.join(" & ") : null;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * search_entries in Postgres: full text ('simple' config over folded text,
 * prefix per word, weights title A › subtitle/keywords B › body C) + pg_trgm
 * word similarity for typos, plus exact lookups for the patterns.
 */
export class PrismaSearchIndexStore implements SearchIndexStore {
  constructor(private readonly prisma: PrismaClient) {}

  async listHashes(): Promise<Map<string, string>> {
    const rows = await this.prisma.searchEntry.findMany({ select: { entityType: true, entityId: true, hash: true } });
    return new Map(rows.map((r) => [`${r.entityType}:${r.entityId}`, r.hash]));
  }

  async upsert(entries: StoredSearchEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const values = entries.map((e) => {
      const title = foldText(e.title);
      const middle = foldText([e.subtitle, e.keywords].filter(Boolean).join(" "));
      const body = foldText(e.body ?? "");
      const searchText = [title, middle, body.slice(0, TRGM_BODY_CHARS)].filter(Boolean).join(" ");
      const id = `${e.entityType}:${e.entityId}`;
      return Prisma.sql`(
        ${id}, ${e.companyId}, ${e.entityType}, ${e.entityId}, ${e.title}, ${e.subtitle}, ${e.body}, ${e.keywords},
        ${searchText},
        setweight(to_tsvector('simple', ${title}), 'A') || setweight(to_tsvector('simple', ${middle}), 'B') || setweight(to_tsvector('simple', ${body}), 'C'),
        ${e.targetType}, ${e.targetId},
        CAST(${e.dates} AS text[])::date[], CAST(${e.amounts.map(String)} AS text[])::numeric[],
        ${e.boost}, ${e.occurredAt}, CAST(${JSON.stringify(e.details)} AS jsonb), ${e.hash}, now()
      )`;
    });
    await this.prisma.$executeRaw`
      INSERT INTO "search_entries" ("id", "companyId", "entityType", "entityId", "title", "subtitle", "body", "keywords",
        "searchText", "tsv", "targetType", "targetId", "dates", "amounts", "boost", "occurredAt", "details", "hash", "updatedAt")
      VALUES ${Prisma.join(values)}
      ON CONFLICT ("entityType", "entityId") DO UPDATE SET
        "companyId" = EXCLUDED."companyId", "title" = EXCLUDED."title", "subtitle" = EXCLUDED."subtitle",
        "body" = EXCLUDED."body", "keywords" = EXCLUDED."keywords", "searchText" = EXCLUDED."searchText",
        "tsv" = EXCLUDED."tsv", "targetType" = EXCLUDED."targetType", "targetId" = EXCLUDED."targetId",
        "dates" = EXCLUDED."dates", "amounts" = EXCLUDED."amounts", "boost" = EXCLUDED."boost",
        "occurredAt" = EXCLUDED."occurredAt", "details" = EXCLUDED."details", "hash" = EXCLUDED."hash",
        "updatedAt" = now()`;
  }

  async remove(keys: { entityType: string; entityId: string }[]): Promise<void> {
    const ids = keys.map((k) => `${k.entityType}:${k.entityId}`);
    for (let i = 0; i < ids.length; i += 500) {
      await this.prisma.searchEntry.deleteMany({ where: { id: { in: ids.slice(i, i + 500) } } });
    }
  }

  async searchText(query: { tokens: string[]; folded: string; fuzzy: boolean } & SearchQueryScope): Promise<SearchHit[]> {
    const tsq = prefixQuery(query.tokens);
    const folded = query.folded;
    const similar = query.fuzzy
      ? Prisma.sql`OR word_similarity(${folded}, "searchText") >= ${SIMILARITY_MIN}`
      : Prisma.empty;
    const fullText = tsq
      ? Prisma.sql`tsv @@ to_tsquery('simple', ${tsq})`
      : Prisma.sql`false`;
    const rank = tsq ? Prisma.sql`ts_rank(tsv, to_tsquery('simple', ${tsq}))` : Prisma.sql`0`;
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT ${COLUMNS},
        (${rank} * 2
          + word_similarity(${folded}, "searchText")
          + CASE WHEN "searchText" LIKE ${escapeLike(folded) + "%"} THEN 1 ELSE 0 END)::float8 AS score
      FROM "search_entries"
      WHERE (${fullText} ${similar})
        ${typesFilter(query.types)}
      ORDER BY score DESC
      LIMIT ${query.limit}`;
    return hits(rows);
  }

  async searchToken(token: string, scope: SearchQueryScope): Promise<SearchHit[]> {
    const needle = foldText(token);
    if (!needle) return [];
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT ${COLUMNS}, 1::float8 AS score FROM "search_entries"
      WHERE "searchText" LIKE ${"%" + escapeLike(needle) + "%"} ${typesFilter(scope.types)}
      ORDER BY "boost" DESC, "occurredAt" DESC NULLS LAST
      LIMIT ${scope.limit}`;
    return hits(rows);
  }

  async searchAmount(value: number, scope: SearchQueryScope): Promise<SearchHit[]> {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT ${COLUMNS}, 1::float8 AS score FROM "search_entries"
      WHERE "amounts" @> ARRAY[${value.toFixed(2)}::numeric] ${typesFilter(scope.types)}
      ORDER BY "occurredAt" DESC NULLS LAST
      LIMIT ${scope.limit}`;
    return hits(rows);
  }

  async searchDates(dates: string[], scope: SearchQueryScope): Promise<SearchHit[]> {
    if (dates.length === 0) return [];
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT ${COLUMNS}, 1::float8 AS score FROM "search_entries"
      WHERE "dates" && CAST(${dates} AS text[])::date[] ${typesFilter(scope.types)}
      ORDER BY "occurredAt" DESC NULLS LAST
      LIMIT ${scope.limit}`;
    return hits(rows);
  }

  async byIds(type: SearchEntityType, ids: string[]): Promise<SearchHit[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT ${COLUMNS}, 1::float8 AS score FROM "search_entries"
      WHERE "entityType" = ${type} AND "entityId" = ANY(${ids}::text[])`;
    return hits(rows);
  }
}
