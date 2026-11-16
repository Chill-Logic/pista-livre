import { stampInBrasilia } from "../shared/date";

/** De qual conta a linha veio. Cresce com C6 etc. */
export type StatementSourceKind = "ASAAS" | "INTER";

export const STATEMENT_SOURCES: StatementSourceKind[] = ["ASAAS", "INTER"];

/** Pedaço `<origem>` do nome do arquivo exportado. */
export function statementSourceSlug(source: StatementSourceKind): string {
  return source.toLowerCase();
}

/**
 * Uma linha do extrato de UMA origem, já normalizada e com a nossa descrição
 * junto. O extrato em si continua read-through: o que é nosso aqui é `note`
 * (escrita pela gestão) e `suggestion` (derivada de um pix que nós emitimos).
 */
export interface StatementLine {
  /** Chave estável da transação na origem — é por ela que a nota é casada. */
  key: string;
  /** Data de calendário (YYYY-MM-DD) ou null quando a origem não devolveu. */
  date: string | null;
  /** Código de tipo da origem (PIX, TRANSFER, PAGAMENTO…). */
  type: string | null;
  /** Descrição da ORIGEM, como veio (nunca sobrescrita — é a prova). */
  originalDescription: string;
  /**
   * Quem pagou (crédito) ou recebeu (débito), quando a origem informa.
   * Fica FORA de `originalDescription` de propósito: a chave da nota é composta
   * dos textos da linha, e mexer neles orfanaria toda descrição já salva.
   */
  counterparty: string | null;
  /** Nossa descrição persistida, se já escreveram uma. */
  note: string | null;
  /**
   * Descrição que o sistema conhece sem ninguém digitar: quando a linha é um
   * pix que NÓS emitimos (transferência/reembolso), é a nossa descrição dele.
   */
  suggestion: string | null;
  /**
   * Transferência entre as NOSSAS contas (Asaas ↔ Inter): dinheiro trocando de
   * bolso, não faturamento nem gasto. Fica FORA dos totais do período, mas a
   * linha continua no extrato — ela é a prova do banco e o saldo tem que fechar.
   */
  internal: boolean;
  /**
   * O sistema reconheceu a contraparte como a própria empresa. É só PISTA: nada
   * sai do total sem alguém marcar, senão um falso positivo apagaria receita em
   * silêncio.
   */
  internalSuggested: boolean;
  /** Com sinal: negativo = saída. */
  amount: number;
  /**
   * Saldo após o lançamento. O Asaas devolve pronto; no Inter é reconstruído a
   * partir do saldo do fim do período (`withRunningBalance`).
   */
  balance: number | null;
}

/** Um lançamento candidato ao casamento de transferência entre contas. */
export interface TransferLeg {
  key: string;
  /** YYYY-MM-DD */
  date: string | null;
  /** Com sinal. */
  amount: number;
}

/** Dias entre duas datas de calendário (b − a). */
function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) /
      86_400_000,
  );
}

/**
 * Casa a SAÍDA de uma conta com a ENTRADA confirmada na outra: mesmo valor
 * (centavo a centavo), a entrada no mesmo dia ou no dia seguinte (pix que cruza
 * a meia-noite). Um para um — dois saques iguais no dia precisam de duas
 * entradas iguais. Tenta primeiro o mesmo dia, para não roubar o par de outro.
 * Devolve as chaves das saídas casadas.
 */
export function pairOwnTransfers(
  outflows: TransferLeg[],
  confirmedInflows: TransferLeg[],
): Set<string> {
  const paired = new Set<string>();
  const used = new Set<string>();
  const cents = (v: number) => Math.round(Math.abs(v) * 100);
  for (const lag of [0, 1]) {
    for (const out of outflows) {
      if (paired.has(out.key) || !out.date || out.amount >= 0) continue;
      const match = confirmedInflows.find(
        (inn) =>
          !used.has(inn.key) &&
          inn.date !== null &&
          inn.amount > 0 &&
          cents(inn.amount) === cents(out.amount) &&
          daysBetween(out.date as string, inn.date) === lag,
      );
      if (!match) continue;
      used.add(match.key);
      paired.add(out.key);
    }
  }
  return paired;
}

/**
 * Saldo corrido de um extrato que não traz saldo por linha (Inter): parte do
 * saldo no FIM do período e desfaz cada lançamento, do mais novo para o mais
 * antigo — o saldo de uma linha é o da linha de cima menos o valor dela.
 *
 * `lines` precisa vir do mais novo para o mais antigo, já na ordem em que o
 * banco os lançou dentro do dia (é a ordem do extrato oficial). Sem âncora
 * (`closing` null) a coluna fica vazia: saldo inventado é pior que saldo nenhum.
 */
export function withRunningBalance<T extends { amount: number; balance: number | null }>(
  lines: T[],
  closing: number | null,
): T[] {
  if (closing === null || !Number.isFinite(closing)) {
    return lines.map((line) => ({ ...line, balance: null }));
  }
  let after = closing;
  return lines.map((line) => {
    const balance = cents(after);
    after = after - line.amount;
    return { ...line, balance };
  });
}

/** O que a gestão anotou sobre um lançamento — texto e classificação. */
export interface StatementAnnotation {
  note: string;
  internal: boolean | null;
}

/** O texto que vai para a coluna "Descrição" (nossa) da planilha. */
export function effectiveDescription(line: StatementLine): string {
  return line.note ?? line.suggestion ?? "";
}

/** Nossa descrição por lançamento, persistida. */
export interface StatementNote {
  id: string;
  source: StatementSourceKind;
  transactionKey: string;
  note: string;
  /** null = ninguém classificou; false = o operador disse que não é interna. */
  internal: boolean | null;
  createdByUserId: string | null;
  updatedAt: Date;
}

/** Uma exportação já feita — o arquivo continua no bucket, rebaixável. */
export interface StatementExport {
  id: string;
  source: StatementSourceKind;
  /** Período exportado (YYYY-MM-DD). */
  startDate: string;
  endDate: string;
  exportedAt: Date;
  fileName: string;
  storageKey: string;
  rowCount: number;
  size: number;
  createdByUserId: string | null;
  createdByName: string | null;
}

/**
 * Chave estável de uma linha do Inter. O extrato v2 do banco não devolve id de
 * transação, então a chave é composta pelo que identifica o lançamento (dia,
 * sentido, valor em centavos, tipo e textos) mais a posição entre lançamentos
 * IDÊNTICOS do mesmo dia — dois pix iguais no mesmo dia continuam sendo duas
 * linhas distintas. É determinística: o passado não muda no extrato, então a
 * mesma consulta recompõe as mesmas chaves e reencontra as descrições.
 */
export function interTransactionKey(
  t: {
    date: string | null;
    type: string | null;
    operation: "C" | "D" | null;
    amount: number;
    title: string | null;
    description: string | null;
  },
  occurrence: number,
): string {
  const cents = Math.round(Math.abs(t.amount) * 100);
  const parts = [
    t.date ?? "",
    t.operation ?? "",
    String(cents),
    t.type ?? "",
    t.title ?? "",
    t.description ?? "",
  ];
  return `${parts.join("|")}#${occurrence}`;
}

/** Um pix que NÓS emitimos (transferência ou reembolso), para casar no extrato. */
export interface EmittedPix {
  source: StatementSourceKind;
  /** Data de calendário (YYYY-MM-DD). */
  date: string;
  /** Positivo — o sinal vem da linha do extrato. */
  amount: number;
  /** Nossa descrição (carrega o "· por <usuário>"). */
  description: string;
}

function matchKey(
  source: StatementSourceKind,
  date: string | null,
  amount: number,
): string {
  return `${source}|${(date ?? "").slice(0, 10)}|${Math.round(Math.abs(amount) * 100)}`;
}

/**
 * Índice (origem, dia, valor) → nossa descrição, com APENAS os casamentos sem
 * ambiguidade: se dois pix nossos batem na mesma chave, nenhum entra — é melhor
 * a linha ficar sem sugestão do que ganhar a descrição do pix errado.
 */
export function buildSuggestionIndex(
  emitted: EmittedPix[],
): Map<string, string> {
  const count = new Map<string, number>();
  const desc = new Map<string, string>();
  for (const e of emitted) {
    const k = matchKey(e.source, e.date, e.amount);
    count.set(k, (count.get(k) ?? 0) + 1);
    desc.set(k, e.description);
  }
  const index = new Map<string, string>();
  for (const [k, n] of count) {
    const value = desc.get(k);
    if (n === 1 && value) index.set(k, value);
  }
  return index;
}

/** Sugestão para uma linha de SAÍDA, ou null (entrada/sem casamento único). */
export function suggestionFor(
  index: Map<string, string>,
  source: StatementSourceKind,
  date: string | null,
  amount: number,
): string | null {
  if (amount >= 0) return null; // só saída: o pix que emitimos sai da conta
  return index.get(matchKey(source, date, amount)) ?? null;
}

/** "2026-09-01" → "01_09_2026" (pedaço de período do nome do arquivo). */
function fileDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day}_${month}_${year}`;
}

/**
 * Nome do arquivo exportado:
 * `yyyymmddhhmmss-extrato-<origem>-dd_mm_yyyy-a-dd_mm_yyyy.xlsx`
 *
 * O carimbo inicial é o INSTANTE da exportação (em Brasília) — duas exportações
 * do mesmo período no mesmo dia não colidem, e a pasta ordena sozinha por
 * quando o arquivo saiu, não pelo período que ele cobre.
 */
export function buildStatementFileName(input: {
  source: StatementSourceKind;
  start: string;
  end: string;
  exportedAt: Date;
}): string {
  const stamp = stampInBrasilia(input.exportedAt);
  const origem = statementSourceSlug(input.source);
  return `${stamp}-extrato-${origem}-${fileDate(input.start)}-a-${fileDate(input.end)}.xlsx`;
}

/** Entrou, saiu e o que sobrou no período — a última linha do extrato. */
export interface StatementTotals {
  /** Soma das entradas operacionais (positivo), sem as transferências internas. */
  inflow: number;
  /** Soma das saídas operacionais, em módulo (positivo), sem as internas. */
  outflow: number;
  /** `inflow − outflow` — pode ser negativo. */
  net: number;
  /** O que entrou vindo da nossa outra conta (informativo, fora do resultado). */
  internalIn: number;
  /** O que saiu para a nossa outra conta (módulo, informativo). */
  internalOut: number;
  /** Quantos lançamentos foram marcados como internos. */
  internalCount: number;
}

/** Arredonda para centavos: somar float a float desvia no 3º decimal. */
function cents(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Totaliza o extrato de UMA origem separando o que é operação do que é só
 * dinheiro trocando de bolso. Uma transferência Asaas→Inter aparece como saída
 * num extrato e entrada no outro: somada, ela infla faturamento E gasto no mesmo
 * valor — o resultado não muda, mas o faturamento, que é o número que vai para a
 * DRE, sim. Por isso a linha marcada como interna sai do total e é reportada à
 * parte, sem nunca sumir do extrato.
 *
 * Fora isso é soma de sinal: entrada ou saída conforme o banco lançou.
 */
export function summarizeStatement(lines: StatementLine[]): StatementTotals {
  let inflow = 0;
  let outflow = 0;
  let internalIn = 0;
  let internalOut = 0;
  let internalCount = 0;
  for (const line of lines) {
    if (line.internal) {
      internalCount += 1;
      if (line.amount >= 0) internalIn += line.amount;
      else internalOut += -line.amount;
      continue;
    }
    if (line.amount >= 0) inflow += line.amount;
    else outflow += -line.amount;
  }
  return {
    inflow: cents(inflow),
    outflow: cents(outflow),
    net: cents(inflow - outflow),
    internalIn: cents(internalIn),
    internalOut: cents(internalOut),
    internalCount,
  };
}
