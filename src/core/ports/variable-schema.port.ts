/**
 * Introspection of the persistence schema, so the template variable catalog can
 * be DERIVED instead of hand-listed: a new column on one of the models below
 * shows up as a usable variable with no code change.
 *
 * The domain must not know Prisma, hence the port. The adapter
 * (`infra/templates/prisma-variable-schema.adapter.ts`) reads the DMMF.
 */

/** How a value is rendered in a document (drives the auto formatter). */
export type VariableKind =
  | "text"
  | "number"
  | "money"
  | "date"
  | "datetime"
  | "boolean"
  | "enum"
  | "list"
  | "slot";

export interface SchemaField {
  name: string;
  kind: VariableKind;
  /** Enum type name (only when `kind === "enum"`), for label lookup. */
  enumName?: string;
  optional: boolean;
}

/** Models that back a variable namespace. */
export type VariableModel =
  | "Customer"
  | "Vehicle"
  | "Rental"
  | "Company"
  | "InspectionPolicy"
  | "Lead";

export interface VariableSchemaProvider {
  /** Usable scalar/enum fields of a model, already filtered (see adapter). */
  fields(model: VariableModel): SchemaField[];
}
