import type { VariableKind } from "../ports/variable-schema.port";

export type { VariableKind };

/**
 * Serializable description of one template variable — what the editor's picker
 * lists. Types only, so client components can import this without dragging the
 * registry (and its resolvers) into the browser bundle.
 */
export interface VariableDto {
  /** Full Handlebars path, e.g. "customer.cpf". */
  key: string;
  label: string;
  description?: string;
  /** Sample rendered value, shown as a hint in the picker. */
  example?: string;
  kind: VariableKind;
  /**
   * For `kind: "list"`: the shape of one element, so the editor can offer
   * `{{this.label}}` & friends inside the matching `{{#each}}`. Keys are bare
   * field names; the editor prefixes them with `this.`.
   */
  itemFields?: VariableDto[];
}

export interface VariableGroupDto {
  /** Namespace, e.g. "customer". */
  key: string;
  label: string;
  /** Curated: renamed/derived/pre-formatted for documents. The good path. */
  variables: VariableDto[];
  /** Derived straight from the schema — every column that has no curated
   *  counterpart. New columns land here automatically. */
  rawVariables: VariableDto[];
}

/** A block replaced by whole HTML before the merge (`{{{caucaoClause}}}`). */
export interface SlotDto {
  key: string;
  label: string;
  description?: string;
}

export interface VariableCatalogDto {
  groups: VariableGroupDto[];
  slots: SlotDto[];
}
