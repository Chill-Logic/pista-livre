import { Prisma } from "@prisma/client";
import type {
  SchemaField,
  VariableKind,
  VariableModel,
  VariableSchemaProvider,
} from "@/core/ports/variable-schema.port";

/**
 * Reads the template variable schema off the Prisma DMMF, so adding a column to
 * one of the mapped models makes it available as a document variable with no
 * code change.
 *
 * Only scalars and enums survive: relations, Json blobs and lists have no
 * meaningful single-value rendering in a contract. On top of that, a denylist
 * drops columns that are plumbing (ids, timestamps, hashes) or private
 * (passwordHash) rather than contract content.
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

/** Plumbing/private columns — never document content, on any model. */
const DENIED_FIELDS = new Set([
  "id",
  "slug",
  "createdAt",
  "updatedAt",
  "passwordHash",
  "documentHash",
  "asaasCustomerId",
  "lastLoginAt",
  "isTest",
  "excludeFromMetrics",
  "autoBillingEnabled",
]);

/**
 * Per-model exclusions. `Vehicle.rate`/`ratePeriod`/`mileage` still exist as
 * columns but are no longer used (price lives on the Rental, km comes from
 * inspections) — offering them as contract variables would be misleading.
 * On `Lead`, the attribution block is analytics, not document content.
 */
const DENIED_BY_MODEL: Partial<Record<VariableModel, RegExp>> = {
  Vehicle: /^(rate|ratePeriod|mileage)$/,
  Lead: /^(first|last|reopen)[A-Z]|^lostReasons$/,
};

function isDenied(model: VariableModel, name: string): boolean {
  if (DENIED_FIELDS.has(name)) return true;
  // Foreign keys and any other `*Id` column: an opaque cuid in a contract.
  if (/Id$/.test(name)) return true;
  return DENIED_BY_MODEL[model]?.test(name) ?? false;
}

export class PrismaVariableSchema implements VariableSchemaProvider {
  private readonly cache = new Map<VariableModel, SchemaField[]>();

  fields(model: VariableModel): SchemaField[] {
    const cached = this.cache.get(model);
    if (cached) return cached;

    const meta = Prisma.dmmf.datamodel.models.find((m) => m.name === model);
    const fields: SchemaField[] = (meta?.fields ?? [])
      .filter((f) => !f.isList && !isDenied(model, f.name))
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
