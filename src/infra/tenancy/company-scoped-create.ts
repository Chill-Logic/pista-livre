import { Prisma, type PrismaClient } from "@prisma/client";
import { currentCompanyId } from "./company-context";

/**
 * Models with an optional scalar `companyId` (the multi-tenant column).
 * Integration is left out: its companyId is required and always given.
 */
export const COMPANY_SCOPED_MODELS: ReadonlySet<string> = new Set(
  Prisma.dmmf.datamodel.models
    .filter((m) => m.fields.some((f) => f.name === "companyId" && f.kind === "scalar" && !f.isRequired))
    .map((m) => m.name),
);

type Data = Record<string, unknown>;

/** The row(s) with the company filled in where the caller left it out (an explicit value, null included, is kept). */
export function withCompany<T extends Data | Data[]>(data: T, companyId: string): T {
  const fill = (row: Data) => (row.companyId === undefined ? { ...row, companyId } : row);
  return (Array.isArray(data) ? data.map(fill) : fill(data)) as T;
}

/**
 * Every create of a company-scoped model gets `companyId` — create,
 * createMany(AndReturn) and the create side of an upsert — whatever the path
 * (repository, AI tool, job, seed). Replaces the boot backfill.
 */
export function companyScopedCreates(base: PrismaClient) {
  return Prisma.defineExtension({
    name: "company-scoped-create",
    query: {
      $allModels: {
        async create({ model, args, query }) {
          if (!COMPANY_SCOPED_MODELS.has(model)) return query(args);
          const id = await currentCompanyId(base);
          return query((id ? { ...args, data: withCompany(args.data as Data, id) } : args) as typeof args);
        },
        async createMany({ model, args, query }) {
          if (!COMPANY_SCOPED_MODELS.has(model)) return query(args);
          const id = await currentCompanyId(base);
          return query((id ? { ...args, data: withCompany(args.data as Data | Data[], id) } : args) as typeof args);
        },
        async createManyAndReturn({ model, args, query }) {
          if (!COMPANY_SCOPED_MODELS.has(model)) return query(args);
          const id = await currentCompanyId(base);
          return query((id ? { ...args, data: withCompany(args.data as Data | Data[], id) } : args) as typeof args);
        },
        async upsert({ model, args, query }) {
          if (!COMPANY_SCOPED_MODELS.has(model)) return query(args);
          const id = await currentCompanyId(base);
          return query((id ? { ...args, create: withCompany(args.create as Data, id) } : args) as typeof args);
        },
      },
    },
  });
}
