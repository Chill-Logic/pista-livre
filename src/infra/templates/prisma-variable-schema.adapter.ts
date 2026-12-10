import { Prisma } from "@prisma/client";
import type {
  SchemaField,
  VariableKind,
  VariableModel,
  VariableSchemaProvider,
} from "@/core/ports/variable-schema.port";
import { isAllowedTemplateField } from "./template-variable-allowlist";

/**
 * Reads the template variable schema off the Prisma DMMF: the kind/enum/optional
 * of each allowed column comes from the schema, never hand-typed.
 *
 * Only scalars and enums survive: relations, Json blobs and lists have no
 * meaningful single-value rendering in a contract. On top of that, only the
 * columns in `TEMPLATE_VARIABLE_ALLOWLIST` are offered — a new column stays out
 * until someone decides it is document content (hashes, tokens and plumbing
 * must never reach a template by default).
 */

const PRISMA_KINDS: Record<string, VariableKind> = {
  String: "text",
  Int: "number",
  BigInt: "number",
  Float: "number",
  Decimal: "money",
  DateTime: "date",
  Boolean: "boolean",
};

export class PrismaVariableSchema implements VariableSchemaProvider {
  private readonly cache = new Map<VariableModel, SchemaField[]>();

  fields(model: VariableModel): SchemaField[] {
    const cached = this.cache.get(model);
    if (cached) return cached;

    const meta = Prisma.dmmf.datamodel.models.find((m) => m.name === model);
    const fields: SchemaField[] = (meta?.fields ?? [])
      .filter((f) => !f.isList && isAllowedTemplateField(model, f.name))
      .flatMap((f) => {
        if (f.kind === "enum") {
          return [
            {
              name: f.name,
              kind: "enum" as VariableKind,
              enumName: f.type,
              optional: !f.isRequired,
            },
          ];
        }
        if (f.kind !== "scalar") return []; // relations
        const kind = PRISMA_KINDS[f.type];
        if (!kind) return []; // Json, Bytes, unsupported natives
        return [{ name: f.name, kind, optional: !f.isRequired }];
      });

    this.cache.set(model, fields);
    return fields;
  }
}
