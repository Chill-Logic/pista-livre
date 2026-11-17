import { WEEKS_PER_MONTH } from "../rentals/rental.entity";

/**
 * A MATEMÁTICA da projeção, pura e compartilhada. Vive aqui porque dois lugares
 * precisam do MESMO número: o simulador na tela e o relatório em PDF que o
 * contador recebe. Duplicar a conta seria aceitar que um dia eles divirjam —
 * e aí o PDF assinado não bate com o que o sócio viu.
 */

/** Padrões da projeção quando não há valor cadastrado/compartilhado. */
export const PROJECTION_DEFAULTS = {
  /** R$/semana — último recurso quando o veículo não tem tarifa nem locação. */
  weeklyRent: 450,
  months: 12,
};

/** Um veículo da frota real, do jeito que o simulador recebe. */
export interface ProjectionVehicle {
  id: string;
  label: string;
  plate: string;
  rented: boolean;
  /** R$/semana da locação dele, senão o da mais recente de um veículo semelhante. */
  weeklyRent: number | null;
  supplierMonthly: number;
  financings: { monthly: number; remaining: number }[];
}

/** Uma linha editável da projeção (real ou hipotética). */
export interface ProjectionRowInput {
  active: boolean;
  /** R$/semana. */
  rent: number;
  /** R$/mês de manutenção (só conta quando alugada). */
  maint: number;
  /** R$/mês de fornecedores. */
  suppliers: number;
  /** R$/mês de financiamento. */
  finance: number;
  /**
   * Por quantos meses essa parcela ainda corre (null = até o fim do horizonte).
   * Sem isso, uma projeção de 36 meses cobraria 36 parcelas de um financiamento
   * ao qual faltam 12 — e a despesa da frota sairia inflada justamente no
   * relatório que vai para o contador.
   */
  financeMonths: number | null;
}

export interface ProjectionRealRow extends ProjectionRowInput {
  id: string;
}

export interface ProjectionExtraRow extends ProjectionRowInput {
  label: string;
  qty: number;
}

/** O estado inteiro da simulação — é isto que o `?sim=` carrega. */
export interface ProjectionState {
  /** R$/semana padrão (base da remetrificação). */
  rent: number;
  /** R$/mês de manutenção padrão (base conservadora). */
  maint: number;
  /** R$/mês de custo fixo da empresa (overhead). */
  company: number;
  months: number;
  rows: ProjectionRealRow[];
  extras: ProjectionExtraRow[];
}

/** Uma linha já calculada para o horizonte inteiro. */
export interface ProjectionLine {
  key: string;
  label: string;
  plate: string;
  active: boolean;
  qty: number;
  rent: number;
  maint: number;
  suppliers: number;
  finance: number;
  /** Meses de parcela considerados (null = o horizonte inteiro). */
  financeMonths: number | null;
  revenue: number;
  maintenance: number;
  suppliersCost: number;
  financing: number;
  cost: number;
  result: number;
}

export interface ProjectionTotals {
  months: number;
  real: ProjectionLine[];
  extra: ProjectionLine[];
  revenue: number;
  maintenance: number;
  suppliers: number;
  financing: number;
  company: number;
  costs: number;
  profit: number;
  /** Lucro ÷ faturamento (0 quando não há faturamento). */
  margin: number;
}

function line(
  key: string,
  label: string,
  plate: string,
  row: ProjectionRowInput,
  qty: number,
  weeks: number,
  months: number,
): ProjectionLine {
  // Veículo parado não gera manutenção (ninguém roda com ela), mas segue custando
  // fornecedor e financiamento — é essa assimetria que torna a frota ociosa cara.
  const revenue = row.active ? row.rent * weeks * qty : 0;
  const maintenance = (row.active ? row.maint * months : 0) * qty;
  const suppliersCost = row.suppliers * months * qty;
  // A parcela só corre enquanto houver parcela: quando o financiamento acaba
  // antes do horizonte, o custo para ali (e o que sobra vira lucro — é esse o
  // alívio que o relatório promete).
  const financeMonths =
    row.financeMonths == null
      ? months
      : Math.min(months, Math.max(0, row.financeMonths));
  const financing = row.finance * financeMonths * qty;
  const cost = maintenance + suppliersCost + financing;
  return {
    key,
    label,
    plate,
    active: row.active,
    qty,
    rent: row.rent,
    maint: row.maint,
    suppliers: row.suppliers,
    finance: row.finance,
    financeMonths: row.financeMonths,
    revenue,
    maintenance,
    suppliersCost,
    financing,
    cost,
    result: revenue - cost,
  };
}

/**
 * Projeta o horizonte inteiro. Aluguel é semanal (mês comercial =
 * `WEEKS_PER_MONTH` semanas); custos são mensais.
 */
export function projectOperation(
  state: ProjectionState,
  vehicles: ProjectionVehicle[],
): ProjectionTotals {
  const months = state.months;
  const weeks = months * WEEKS_PER_MONTH;

  const real = state.rows.map((row) => {
    const v = vehicles.find((x) => x.id === row.id);
    return line(row.id, v?.label ?? "Veículo", v?.plate ?? "", row, 1, weeks, months);
  });
  const extra = state.extras.map((row, i) =>
    line(`x${i}`, row.label, "", row, row.qty, weeks, months),
  );

  const all = [...real, ...extra];
  const sum = (pick: (l: ProjectionLine) => number) =>
    all.reduce((s, l) => s + pick(l), 0);

  const revenue = sum((l) => l.revenue);
  const maintenance = sum((l) => l.maintenance);
  const suppliers = sum((l) => l.suppliersCost);
  const financing = sum((l) => l.financing);
  const company = state.company * months;
  const costs = maintenance + suppliers + financing + company;
  const profit = revenue - costs;

  return {
    months,
    real,
    extra,
    revenue,
    maintenance,
    suppliers,
    financing,
    company,
    costs,
    profit,
    margin: revenue > 0 ? profit / revenue : 0,
  };
}

/**
 * Quantos meses a parcela SOMADA do veículo ainda corre. Com um financiamento
 * só é o número dele. Com dois de prazos diferentes, é a média ponderada pelo
 * valor — que devolve o desembolso EXATO sempre que o horizonte for maior que o
 * prazo mais longo (ou menor que o mais curto), e só aproxima no meio do
 * caminho. Guardar um prazo por financiamento exigiria uma lista por linha no
 * `?sim=`, e a linha da tela é um número editável só.
 */
function blendedFinanceMonths(
  financings: { monthly: number; remaining: number }[],
): number | null {
  const total = financings.reduce((s, f) => s + f.monthly, 0);
  if (total <= 0) return null; // sem parcela, não há prazo a limitar
  const weighted = financings.reduce((s, f) => s + f.monthly * f.remaining, 0);
  return weighted / total;
}

/** Estado inicial a partir da frota real (o que a tela mostra sem `?sim=`). */
export function seedProjectionState(
  vehicles: ProjectionVehicle[],
  defaults: { rent: number; maint: number; company: number; months: number },
): ProjectionState {
  return {
    rent: defaults.rent,
    maint: defaults.maint,
    company: defaults.company,
    months: defaults.months,
    rows: vehicles.map((v) => ({
      id: v.id,
      active: v.rented,
      rent: v.weeklyRent ?? defaults.rent,
      maint: defaults.maint,
      suppliers: v.supplierMonthly,
      finance: v.financings.reduce((s, f) => s + f.monthly, 0),
      financeMonths: blendedFinanceMonths(v.financings),
    })),
    extras: [],
  };
}

// --- `?sim=` -----------------------------------------------------------------
// JSON compacto em base64url: o estado inteiro cabe na URL, então a simulação é
// compartilhável por link E o relatório em PDF lê EXATAMENTE o que foi visto.
// Chaves curtas (r/m/c/mo/rows/ex) porque é URL, não API.

interface EncodedState {
  r: number;
  m: number;
  c: number;
  mo: number;
  // `null` é valor legítimo (prazo de parcela indefinido), por isso não é
  // `number[]`; posições a mais no fim são campos novos lidos por quem souber.
  rows: Record<string, (number | null)[]>;
  ex: unknown[][];
}

// btoa/atob (não Buffer): este módulo roda no servidor E no componente de
// cliente do simulador, e Buffer não existe no navegador.
function toBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): string {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeProjectionState(state: ProjectionState): string {
  const encoded: EncodedState = {
    r: state.rent,
    m: state.maint,
    c: state.company,
    mo: state.months,
    rows: Object.fromEntries(
      state.rows.map((r) => [
        r.id,
        [
          r.active ? 1 : 0,
          r.rent,
          r.maint,
          r.suppliers,
          r.finance,
          r.financeMonths,
        ],
      ]),
    ),
    ex: state.extras.map((e) => [
      e.label,
      e.active ? 1 : 0,
      e.rent,
      e.maint,
      e.suppliers,
      e.finance,
      e.qty,
      e.financeMonths,
    ]),
  };
  return toBase64Url(JSON.stringify(encoded));
}

/**
 * Lê o `?sim=`. O que vier torto (link truncado, chave que sumiu da frota) cai
 * no default da frota real em vez de estourar — um link velho ainda abre.
 */
export function decodeProjectionState(
  value: string | undefined,
  vehicles: ProjectionVehicle[],
  defaults: { rent: number; maint: number; company: number; months: number },
): ProjectionState {
  const seeded = seedProjectionState(vehicles, defaults);
  if (!value) return seeded;

  let parsed: Partial<EncodedState> | null = null;
  try {
    parsed = JSON.parse(fromBase64Url(value)) as Partial<EncodedState>;
  } catch {
    return seeded;
  }
  if (!parsed || typeof parsed !== "object") return seeded;

  const num = (v: unknown, fallback: number): number =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;

  // Prazo da parcela: `null` é uma resposta ("corre o horizonte inteiro"),
  // ausente é um link velho (cai no default da frota).
  const optMonths = (v: unknown, fallback: number | null): number | null => {
    if (v === null) return null;
    return typeof v === "number" && Number.isFinite(v) ? v : fallback;
  };

  const overrides = (parsed.rows ?? {}) as Record<string, (number | null)[]>;
  const rows = seeded.rows.map((row) => {
    const o = overrides[row.id];
    if (!Array.isArray(o)) return row;
    return {
      id: row.id,
      active: !!o[0],
      rent: num(o[1], row.rent),
      maint: num(o[2], row.maint),
      suppliers: num(o[3], row.suppliers),
      finance: num(o[4], row.finance),
      // Link antigo não traz o prazo (posição nova): cai no da frota real, que
      // é o número certo — e não no "corre para sempre" de antes.
      financeMonths: optMonths(o[5], row.financeMonths),
    };
  });

  const extras = (Array.isArray(parsed.ex) ? parsed.ex : []).map((e) => ({
    label: String(e[0] ?? "Veículo adicional"),
    active: !!e[1],
    rent: num(e[2], 0),
    maint: num(e[3], 0),
    suppliers: num(e[4], 0),
    finance: num(e[5], 0),
    qty: Math.max(1, Math.round(num(e[6], 1))),
    financeMonths: optMonths(e[7], null),
  }));

  return {
    rent: num(parsed.r, seeded.rent),
    maint: num(parsed.m, seeded.maint),
    company: num(parsed.c, seeded.company),
    months: Math.max(1, Math.round(num(parsed.mo, seeded.months))),
    rows,
    extras,
  };
}
