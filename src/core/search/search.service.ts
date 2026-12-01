import { calendarPartsInBrasilia } from "@/core/shared/date";
import type { SearchEntityType, SearchHit } from "./search-entry";
import { detectSearchPatterns, patternLabel, type SearchPattern } from "./search-patterns";
import { groupHits, type SearchGroup } from "./search-ranking";
import { foldText, queryTokens } from "./search-text";
import type { CustomerIdsByCpf, GuideMatch, GuideSearch, SearchIndexStore } from "./search.ports";

export interface SearchQuery {
  q: string;
  /** Only these kinds ("ver mais" of one group). */
  types?: SearchEntityType[];
  /** Items per group (default 5). */
  perGroup?: number;
}

export interface SearchResponse {
  query: string;
  /** What the query was recognized as ("Placa TUJ-4I72", "Valor R$ 130,16"). */
  patterns: string[];
  groups: SearchGroup[];
  /** Sections of the system's manual (only when not narrowed by type). */
  guide: GuideMatch[];
}

/** Per pattern, which kinds it can land on. */
const PATTERN_TYPES: Record<SearchPattern["kind"], SearchEntityType[] | undefined> = {
  plate: ["vehicle", "rental", "maintenance", "maintenanceRequest", "inspection", "payment"],
  rentalCode: ["rental", "payment", "receipt"],
  cpf: ["customer"],
  phone: ["customer", "lead", "partner", "proposal"],
  email: ["customer", "lead", "partner", "proposal"],
  amount: undefined,
  date: undefined,
  e2e: undefined,
};

/**
 * The universal search: recognized patterns first (direct hits), then text
 * (full text + typo tolerance), grouped by kind in the owner's order. No AI:
 * index, patterns and ranking only.
 */
export class SearchService {
  constructor(
    private readonly store: SearchIndexStore,
    private readonly customerIdsByCpf: CustomerIdsByCpf,
    private readonly guide: GuideSearch,
  ) {}

  async search(query: SearchQuery, now = new Date()): Promise<SearchResponse> {
    const q = query.q.trim().slice(0, 120);
    const perGroup = Math.min(Math.max(query.perGroup ?? 5, 1), 50);
    if (q.length === 0) return { query: q, patterns: [], groups: [], guide: [] };

    const patterns = detectSearchPatterns(q, calendarPartsInBrasilia(now));
    const tokens = queryTokens(q);
    // Enough to rank and to count "ver mais" without pulling the table.
    const limit = query.types?.length ? Math.max(perGroup * 2, 60) : 150;

    const scopeFor = (kind: SearchPattern["kind"]) => {
      const allowed = PATTERN_TYPES[kind];
      const types = allowed && query.types ? allowed.filter((t) => query.types!.includes(t)) : (allowed ?? query.types);
      return { types, limit };
    };

    const lookups: Promise<SearchHit[]>[] = patterns.map((pattern) => this.byPattern(pattern, scopeFor(pattern.kind)));
    // A recognized pattern already answered the numbers: text search only
    // for real words (a plate's "pla", a name next to a value), and without
    // typo tolerance — "pla1012" is "similar" to every other plate.
    const hasWords = tokens.some((t) => /[a-z]{3,}/.test(t));
    if (tokens.length > 0 && (patterns.length === 0 || hasWords)) {
      lookups.push(
        this.store.searchText({
          tokens,
          folded: foldText(q),
          types: query.types,
          limit,
          // Typos only from 4 letters on: "fin" is a prefix, not a misspelling.
          fuzzy: patterns.length === 0 && foldText(q).replace(/\s/g, "").length >= 4,
        }),
      );
    }
    const hits = (await Promise.all(lookups)).flat();

    const shortcutLabel = patterns.length > 0 ? patterns.map(patternLabel).join(" · ") : null;
    const groups = groupHits(hits, { tokens, perGroup, shortcutLabel, now });
    const guide = query.types?.length ? [] : this.guide(q).slice(0, 3);
    return { query: q, patterns: patterns.map(patternLabel), groups, guide };
  }

  private async byPattern(
    pattern: SearchPattern,
    scope: { types?: SearchEntityType[]; limit: number },
  ): Promise<SearchHit[]> {
    if (scope.types && scope.types.length === 0) return [];
    const asPattern = (hits: SearchHit[]) => hits.map((h) => ({ ...h, match: "pattern" as const }));
    switch (pattern.kind) {
      case "cpf": {
        const ids = await this.customerIdsByCpf(pattern.value);
        return asPattern(ids.length ? await this.store.byIds("customer", ids) : []);
      }
      case "amount":
        return asPattern(await this.store.searchAmount(pattern.value, scope));
      case "date":
        return asPattern(await this.store.searchDates(pattern.dates, scope));
      case "plate":
      case "rentalCode":
      case "phone":
      case "email":
      case "e2e":
        return asPattern(await this.store.searchToken(pattern.value.toLowerCase(), scope));
    }
  }
}
