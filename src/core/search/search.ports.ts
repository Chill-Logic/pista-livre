import type { SearchEntityType, SearchEntry, SearchHit } from "./search-entry";

export interface StoredSearchEntry extends SearchEntry {
  /** Fingerprint of the projection: unchanged rows are not rewritten. */
  hash: string;
}

export interface SearchQueryScope {
  types?: SearchEntityType[];
  limit: number;
}

/** The index table (Postgres: search_entries + pg_trgm). */
export interface SearchIndexStore {
  /** `type:id` → hash of everything indexed. */
  listHashes(): Promise<Map<string, string>>;
  upsert(entries: StoredSearchEntry[]): Promise<void>;
  remove(keys: { entityType: string; entityId: string }[]): Promise<void>;
  /** Full text (prefix per word) + typo-tolerant similarity when `fuzzy`. */
  searchText(query: { tokens: string[]; folded: string; fuzzy: boolean } & SearchQueryScope): Promise<SearchHit[]>;
  /** Exact token among the keywords/text (plate, code, phone digits, e-mail, E2E). */
  searchToken(token: string, scope: SearchQueryScope): Promise<SearchHit[]>;
  /** Records carrying this money value. */
  searchAmount(value: number, scope: SearchQueryScope): Promise<SearchHit[]>;
  /** Records about any of these calendar days (`YYYY-MM-DD`). */
  searchDates(dates: string[], scope: SearchQueryScope): Promise<SearchHit[]>;
  /** Given records (the CPF lookup lands on customer ids). */
  byIds(type: SearchEntityType, ids: string[]): Promise<SearchHit[]>;
}

/** Everything indexable, freshly projected from the real tables. */
export interface SearchSource {
  loadAll(): Promise<SearchEntry[]>;
  /**
   * Only the entries of records changed since `since` (and of the records
   * that show them), plus the `type:id` of every record that still exists.
   * Null = too much changed; the caller does the full sync.
   */
  loadChanged(since: Date): Promise<{ entries: SearchEntry[]; existing: Set<string> } | null>;
}

/** CPF is encrypted: the customer is found by its blind index. */
export type CustomerIdsByCpf = (cpf: string) => Promise<string[]>;

/** A section of the system's manual that matched. */
export interface GuideMatch {
  id: string;
  title: string;
  text: string;
}

export type GuideSearch = (query: string) => GuideMatch[];
