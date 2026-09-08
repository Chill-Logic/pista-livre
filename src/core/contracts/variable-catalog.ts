import type {
  SchemaField,
  VariableKind,
  VariableModel,
  VariableSchemaProvider,
} from "../ports/variable-schema.port";
import type {
  SlotDto,
  VariableCatalogDto,
  VariableDto,
  VariableGroupDto,
} from "./variable-catalog.types";
import { enumLabel, money, short, stamp } from "./variable-format";

/**
 * The single source of truth for document (contract/proposal) variables.
 *
 * A catalog is a list of namespaces. Each namespace mixes two tiers:
 *
 *  - CURATED: renamed/derived/pre-formatted variables written by hand. These are
 *    the ones templates already use (`customer.cpf` is really `document`,
 *    `vehicle.brandModel` joins two relations), so they can never be dropped.
 *  - AUTO: every remaining column of the backing model, discovered through
 *    `VariableSchemaProvider`. Add a column to the schema and it becomes a usable
 *    variable with no code change.
 *
 * `describeCatalog` (what the editor lists) and `resolveVariables` (what
 * Handlebars merges) walk the SAME definition — that's what stops the catalog
 * from drifting away from the resolver, which is how the hand-written list
 * ended up missing `policy.*` and `rental.billingTiming`.
 */

export interface CuratedVariable<Ctx> {
  /** Key within the namespace, e.g. "cpf" → "customer.cpf". */
  key: string;
  label: string;
  description?: string;
  example?: string;
  kind: VariableKind;
  resolve: (ctx: Ctx) => unknown;
  /** Raw column(s) this derived variable stands in for — hidden from the auto
   *  tier so the user is not offered the crude version of the same thing. */
  replaces?: string[];
  /**
   * For `kind: "list"`: the fields of one element, addressed as `this.<key>`
   * inside `{{#each}}`. Without this the loop body is undiscoverable — the
   * editor would have nothing to offer between the block tags.
   */
  item?: { key: string; label: string; description?: string; kind: VariableKind }[];
}

export interface NamespaceDef<Ctx> {
  key: string;
  label: string;
  /** Backing model for the auto tier. Omit for a fully curated namespace. */
  model?: VariableModel;
  curated: CuratedVariable<Ctx>[];
  /** Raw row for the auto tier (same shape as the table). */
  raw?: (ctx: Ctx) => Record<string, unknown> | null | undefined;
  /** Extra auto-tier exclusions — columns owned by ANOTHER namespace (the
   *  caution columns live on `rentals` but are surfaced as `caution.*`). */
  suppressRaw?: string[];
}

export interface CatalogDef<Ctx> {
  namespaces: NamespaceDef<Ctx>[];
  slots: SlotDto[];
}

/** Portuguese names for the columns reachable through the auto tier. */
const FIELD_LABELS_PT: Record<string, string> = {
  name: "Nome",
  legalName: "Razão social",
  tradeName: "Nome fantasia",
  representative: "Representante legal",
  email: "E-mail",
  phone: "Telefone",
  document: "CPF/CNPJ",
  rg: "RG",
  nationality: "Nacionalidade",
  maritalStatus: "Estado civil",
  profession: "Profissão",
  birthDate: "Data de nascimento",
  driverLicense: "CNH",
  driverLicenseIssuedAt: "CNH — emissão",
  driverLicenseValidUntil: "CNH — validade",
  addressLine: "Logradouro",
  addressNumber: "Número",
  neighborhood: "Bairro",
  complement: "Complemento",
  city: "Cidade",
  state: "Estado",
  zip: "CEP",
  plate: "Placa",
  year: "Ano",
  color: "Cor",
  chassis: "Chassi",
  renavam: "Renavam",
  status: "Status",
  code: "Código",
  startDate: "Data de início",
  endDate: "Data de término",
  rate: "Valor",
  ratePeriod: "Periodicidade",
  paymentMethod: "Forma de pagamento",
  paymentWeekday: "Dia da cobrança",
  rentBillingTiming: "Momento da cobrança",
  cautionType: "Tipo de caução",
  cautionTotal: "Caução — total",
  cautionInstallmentValue: "Caução — parcela",
  cautionWeekday: "Caução — dia",
  notes: "Observações",
  source: "Origem",
  desiredVehicle: "Veículo desejado",
  lostReason: "Motivo da perda",
  reopenReason: "Motivo da retomada",
  fullEveryDays: "Vistoria completa (dias)",
  kmEveryDays: "Leitura de km (dias)",
  kmEveryKm: "Leitura de km (km)",
  kmOnMaintenance: "Ler km na manutenção",
};

/** "addressLine" → "Address line", last resort when there is no PT name. */
function prettify(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function autoLabel(name: string): string {
  return FIELD_LABELS_PT[name] ?? prettify(name);
}

/** Renders a raw column value the way documents expect it (a ready string). */
export function formatAuto(
  value: unknown,
  kind: VariableKind,
  enumName?: string,
): unknown {
  if (value == null) return "";
  switch (kind) {
    case "money":
      return money(typeof value === "number" ? value : Number(value));
    case "date":
      return short(value as Date | string);
    case "datetime":
      return stamp(value as Date | string);
    case "boolean":
      return value ? "Sim" : "Não";
    case "enum":
      return enumLabel(enumName, String(value));
    default:
      return String(value);
  }
}

/** Auto-tier fields of a namespace: every column not covered by a curated one. */
function autoFields<Ctx>(
  ns: NamespaceDef<Ctx>,
  schema: VariableSchemaProvider,
): SchemaField[] {
  if (!ns.model) return [];
  const covered = new Set<string>(ns.suppressRaw ?? []);
  for (const v of ns.curated) {
    covered.add(v.key); // same-named curated variable wins
    for (const r of v.replaces ?? []) covered.add(r);
  }
  return schema.fields(ns.model).filter((f) => !covered.has(f.name));
}

/** Serializable catalog for the editor (no resolvers cross to the client). */
export function describeCatalog<Ctx>(
  def: CatalogDef<Ctx>,
  schema: VariableSchemaProvider,
): VariableCatalogDto {
  const groups: VariableGroupDto[] = def.namespaces.map((ns) => {
    const variables: VariableDto[] = ns.curated.map((v) => ({
      key: `${ns.key}.${v.key}`,
      label: v.label,
      description: v.description,
      example: v.example,
      kind: v.kind,
      itemFields: v.item?.map((f) => ({
        key: f.key,
        label: f.label,
        description: f.description,
        kind: f.kind,
      })),
    }));
    const rawVariables: VariableDto[] = autoFields(ns, schema).map((f) => ({
      key: `${ns.key}.${f.name}`,
      label: autoLabel(f.name),
      description: `Campo do cadastro (${f.name}).`,
      kind: f.kind,
    }));
    return { key: ns.key, label: ns.label, variables, rawVariables };
  });

  return { groups, slots: def.slots };
}

/** The nested object Handlebars merges. Mirrors `describeCatalog` key for key. */
export function resolveVariables<Ctx>(
  def: CatalogDef<Ctx>,
  schema: VariableSchemaProvider,
  ctx: Ctx,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const ns of def.namespaces) {
    const values: Record<string, unknown> = {};

    // Auto tier first, so a curated variable always wins on collision. A missing
    // row (no vehicle picked on a proposal) still emits every key as empty —
    // the catalog and the resolved object must agree key for key, or the picker
    // would offer something that silently does not exist.
    const row = ns.raw?.(ctx);
    for (const f of autoFields(ns, schema)) {
      values[f.name] = formatAuto(row?.[f.name], f.kind, f.enumName);
    }
    for (const v of ns.curated) values[v.key] = v.resolve(ctx);

    out[ns.key] = values;
  }

  return out;
}

/** Every key the catalog advertises, e.g. "customer.cpf". */
export function catalogKeys(catalog: VariableCatalogDto): string[] {
  return catalog.groups.flatMap((g) =>
    [...g.variables, ...g.rawVariables].map((v) => v.key),
  );
}
