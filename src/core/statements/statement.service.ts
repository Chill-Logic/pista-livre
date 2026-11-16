import { ValidationError, NotFoundError } from "../shared/errors";
import type { PaymentReadPort } from "../ports/payment-read.port";
import type { BankReadPort } from "../ports/bank-read.port";
import type { FileStorage } from "../ports/storage.port";
import {
  documentsMatch,
  isCompanyOwnAccount,
  isCompanySelf,
  type CompanyLike,
} from "../shared/company-match";
import type {
  SpreadsheetColumn,
  SpreadsheetWriter,
} from "../ports/spreadsheet.port";
import {
  buildStatementFileName,
  buildSuggestionIndex,
  effectiveDescription,
  interTransactionKey,
  statementSourceSlug,
  suggestionFor,
  summarizeStatement,
  type EmittedPix,
  type StatementExport,
  type StatementLine,
  type StatementSourceKind,
  type StatementTotals,
  pairOwnTransfers,
  withRunningBalance,
} from "./statement.entity";
import type { StatementRepository } from "./statement.repository";

/** "Fulano · 123.456.789-00" — o que a tela e a planilha mostram na coluna de
 *  quem pagou/recebeu. Só o que veio: o banco decide o que informa. */
function counterpartyLabel(
  party: { name: string | null; document: string | null } | null | undefined,
): string | null {
  if (!party) return null;
  const parts = [party.name, party.document].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

interface LineParties {
  payerDocument: string | null;
  payeeDocument: string | null;
}

/**
 * O nosso CNPJ grudado numa contraparte que NÃO é a empresa (o boleto da
 * HINOVA com o documento do pagador, que somos nós) sai: senão a linha mostra
 * o nosso CNPJ como se fosse do outro e a pista de transferência interna
 * acende num pagamento a terceiro — a empresa estaria só de UM lado.
 */
function ownDocumentOff<T extends { name: string | null; document: string | null }>(
  party: T | null | undefined,
  company: CompanyLike | null,
): T | null {
  if (!party) return null;
  if (!company?.document || !party.document || !party.name) return party;
  const docIsOurs = documentsMatch(party.document, company.document) === true;
  const nameIsOurs = isCompanyOwnAccount({ name: party.name }, company);
  return docIsOurs && !nameIsOurs ? { ...party, document: null } : party;
}

/** O extrato cru de uma origem, antes das nossas anotações. */
interface RawStatement {
  lines: StatementLine[];
  truncated: boolean;
  /** CPF/CNPJ de pagador e recebedor por chave, quando a origem informa (Inter). */
  parties: Map<string, LineParties>;
}

/** Teto de segurança do extrato do Asaas: 50 páginas × 100 = 5.000 linhas. */
const MAX_PAGES = 50;
const PAGE = 100;

/** Período consultado (datas de calendário, YYYY-MM-DD). */
export interface StatementPeriod {
  start: string;
  end: string;
}

export interface StatementView {
  source: StatementSourceKind;
  lines: StatementLine[];
  /** Entrou, saiu e resultado do período — o fechamento do extrato. */
  totals: StatementTotals;
  /** A origem tem mais linhas do que o teto de páginas devolveu. */
  truncated: boolean;
  /** Mensagem quando a origem não respondeu (fora do ar / não configurada). */
  error: string | null;
}

/** `YYYY-MM-DD` → Date à meia-noite UTC (data de calendário, sem deslizar dia). */
function calendarDate(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
}

/** "2026-10-31" → "2026-11-01". */
function nextCalendarDay(iso: string): string {
  const d = calendarDate(iso);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * O extrato para conferir e exportar. O extrato em si continua READ-THROUGH
 * (Asaas e Inter ao vivo, sem espelho local): o que esta camada persiste é só o
 * que é nosso — a descrição que a gestão escreve para cada lançamento e o
 * arquivo .xlsx já exportado, que fica guardado para ser rebaixado idêntico.
 *
 * As descrições são casadas pela CHAVE da transação (id no Asaas, chave composta
 * no Inter), então sobrevivem a qualquer reconsulta do período.
 */
export class StatementService {
  constructor(
    private readonly repo: StatementRepository,
    private readonly asaas: PaymentReadPort,
    private readonly bank: BankReadPort,
    private readonly storage: FileStorage,
    private readonly spreadsheet: SpreadsheetWriter,
    /** Pix que NÓS emitimos (transferências + reembolsos), p/ sugerir descrição. */
    private readonly listEmittedPix: () => Promise<EmittedPix[]>,
    /** A locadora, p/ reconhecer a contraparte como nós mesmos (pista, não decisão). */
    private readonly getCompany: () => Promise<CompanyLike | null>,
    /** Rótulo PT do código de tipo da origem (vive na borda, não no domínio). */
    private readonly typeLabel: (code: string | null) => string,
  ) {}

  /**
   * Extrato de UMA origem no período, com as nossas descrições já aplicadas.
   * Falha de provedor não derruba a tela: volta em `error` para a aba dizer o
   * que houve (a outra aba continua utilizável).
   */
  async load(
    source: StatementSourceKind,
    period: StatementPeriod,
  ): Promise<StatementView> {
    try {
      const { lines, truncated } = await this.fetchLines(source, period);
      return {
        source,
        lines,
        totals: summarizeStatement(lines),
        truncated,
        error: null,
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Não foi possível consultar o extrato";
      return {
        source,
        lines: [],
        totals: summarizeStatement([]),
        truncated: false,
        error: message,
      };
    }
  }

  /** Grava (ou apaga, quando o texto fica vazio) a nossa descrição da linha. */
  async saveNote(input: {
    source: StatementSourceKind;
    transactionKey: string;
    note: string;
    transactionDate: string | null;
    amount: number | null;
    originalDescription: string | null;
    userId: string | null;
  }): Promise<void> {
    const key = input.transactionKey.trim();
    if (!key) throw new ValidationError("Lançamento inválido");
    const note = input.note.trim().slice(0, 500);

    await this.repo.saveNote({
      ...this.lineRef(input),
      transactionKey: key,
      note,
    });
  }

  /**
   * Marca (ou desmarca) o lançamento como transferência entre as NOSSAS contas.
   * A linha continua no extrato — é a prova do banco e o saldo tem que fechar —,
   * mas sai dos totais de entrada/saída e passa a ser reportada à parte: dinheiro
   * trocando de bolso não é faturamento nem gasto.
   */
  async setInternal(input: {
    source: StatementSourceKind;
    transactionKey: string;
    internal: boolean;
    transactionDate: string | null;
    amount: number | null;
    originalDescription: string | null;
    userId: string | null;
  }): Promise<void> {
    const key = input.transactionKey.trim();
    if (!key) throw new ValidationError("Lançamento inválido");

    await this.repo.setInternal({
      ...this.lineRef(input),
      transactionKey: key,
      internal: input.internal,
    });
  }

  /** O snapshot da linha que acompanha qualquer anotação nossa (auditoria). */
  private lineRef(input: {
    source: StatementSourceKind;
    transactionKey: string;
    transactionDate: string | null;
    amount: number | null;
    originalDescription: string | null;
    userId: string | null;
  }) {
    return {
      source: input.source,
      transactionKey: input.transactionKey,
      transactionDate:
        input.transactionDate && isIsoDate(input.transactionDate)
          ? calendarDate(input.transactionDate)
          : null,
      amount: input.amount,
      originalDescription: input.originalDescription,
      createdByUserId: input.userId,
    };
  }

  /**
   * Gera a planilha de cada origem pedida, guarda no bucket e registra a
   * exportação. O download é separado (`readExport`) justamente porque o
   * arquivo fica salvo: o mesmo .xlsx pode ser baixado de novo meses depois.
   *
   * Cada origem é INDEPENDENTE: se o banco de uma estiver fora do ar, a outra
   * ainda é exportada e a falha volta em `failures` — um provedor instável não
   * pode anular o extrato que já está pronto. Só estoura quando NENHUMA saiu.
   */
  async export(input: {
    sources: StatementSourceKind[];
    period: StatementPeriod;
    userId: string | null;
    userName: string | null;
  }): Promise<{
    exports: StatementExport[];
    failures: { source: StatementSourceKind; message: string }[];
  }> {
    const sources = input.sources.filter((s, i, all) => all.indexOf(s) === i);
    if (sources.length === 0) {
      throw new ValidationError("Escolha ao menos uma origem para exportar");
    }
    this.assertPeriod(input.period);

    const exports: StatementExport[] = [];
    const failures: { source: StatementSourceKind; message: string }[] = [];

    for (const source of sources) {
      try {
        exports.push(await this.exportOne(source, input));
      } catch (error) {
        failures.push({
          source,
          message:
            error instanceof Error
              ? error.message
              : "Não foi possível exportar esta origem",
        });
      }
    }

    if (exports.length === 0) {
      throw new ValidationError(
        failures.map((f) => f.message).join(" · ") ||
          "Não foi possível exportar",
      );
    }
    return { exports, failures };
  }

  /** Uma origem: consulta, monta a planilha, guarda o arquivo e registra. */
  private async exportOne(
    source: StatementSourceKind,
    input: {
      period: StatementPeriod;
      userId: string | null;
      userName: string | null;
    },
  ): Promise<StatementExport> {
    const { lines, truncated } = await this.fetchLines(source, input.period);
    const buffer = await this.spreadsheet.write([
      {
        name: source === "ASAAS" ? "Asaas" : "Inter",
        columns: this.columnsFor(source),
        rows: this.rowsFor(source, lines),
        footerRows: this.footerRowsFor(source, lines, truncated),
      },
    ]);

    // O instante é resolvido por arquivo: exportar as duas origens gera dois
    // nomes, cada um com o seu carimbo (e nunca um nome repetido).
    const exportedAt = new Date();
    const fileName = buildStatementFileName({
      source,
      start: input.period.start,
      end: input.period.end,
      exportedAt,
    });
    const stored = await this.storage.put({
      namespace: `extratos/${statementSourceSlug(source)}`,
      filename: fileName,
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      body: buffer,
    });

    return this.repo.createExport({
      source,
      startDate: calendarDate(input.period.start),
      endDate: calendarDate(input.period.end),
      exportedAt,
      fileName,
      storageKey: stored.key,
      rowCount: lines.length,
      size: stored.size,
      createdByUserId: input.userId,
      createdByName: input.userName,
    });
  }

  /** Descrições já escritas (o histórico que a IA consulta para descrever igual). */
  describedNotes(limit = 1000) {
    return this.repo.describedNotes(limit);
  }

  listExports(limit = 50): Promise<StatementExport[]> {
    return this.repo.listExports(limit);
  }

  /** O arquivo guardado, para rebaixar exatamente o que foi entregue antes. */
  async readExport(
    id: string,
  ): Promise<{ record: StatementExport; bytes: Buffer }> {
    const record = await this.repo.findExportById(id);
    if (!record) throw new NotFoundError("StatementExport", id);
    const bytes = await this.storage.read(record.storageKey);
    if (!bytes) {
      throw new NotFoundError("StatementExport file", record.storageKey);
    }
    return { record, bytes };
  }

  /** Apaga a exportação e o arquivo — nada de registro apontando p/ bucket vazio. */
  async deleteExport(id: string): Promise<void> {
    const record = await this.repo.findExportById(id);
    if (!record) throw new NotFoundError("StatementExport", id);
    await this.storage.delete(record.storageKey).catch(() => undefined);
    await this.repo.deleteExport(id);
  }

  // --- interno -------------------------------------------------------------

  private assertPeriod(period: StatementPeriod): void {
    if (!isIsoDate(period.start) || !isIsoDate(period.end)) {
      throw new ValidationError("Informe o período (início e fim)");
    }
    if (period.start > period.end) {
      throw new ValidationError("O início do período é depois do fim");
    }
  }

  /** Busca a origem ao vivo e aplica nota + sugestão. Propaga falha do provedor. */
  private async fetchLines(
    source: StatementSourceKind,
    period: StatementPeriod,
  ): Promise<{ lines: StatementLine[]; truncated: boolean }> {
    this.assertPeriod(period);
    const company = await this.getCompany().catch(() => null);
    const raw =
      source === "ASAAS"
        ? await this.fetchAsaas(period)
        : await this.fetchInter(period, { company });

    const [notes, emitted] = await Promise.all([
      this.repo.notesByKeys(
        source,
        raw.lines.map((l) => l.key),
      ),
      this.listEmittedPix().catch(() => [] as EmittedPix[]),
    ]);
    const byKey = new Map(notes.map((n) => [n.transactionKey, n]));
    const suggestions = buildSuggestionIndex(emitted);
    const pairedWithInter =
      source === "ASAAS"
        ? await this.asaasTransfersConfirmedByInter(raw.lines, period, company)
        : new Set<string>();

    const lines = raw.lines.map((line) => {
      const annotation = byKey.get(line.key);
      const looksInternal = this.looksInternal(line, company);
      // A decisão do operador vale sempre (inclusive "não é interna"); só a
      // linha que ninguém classificou recebe a marcação automática.
      const internal =
        annotation?.internal ??
        (pairedWithInter.has(line.key) ||
          this.isSureInternal(line.amount, raw.parties.get(line.key) ?? null, company));
      return {
        ...line,
        note: annotation?.note ? annotation.note : null,
        suggestion: suggestionFor(suggestions, source, line.date, line.amount),
        internal,
        internalSuggested: looksInternal,
      };
    });
    return { lines, truncated: raw.truncated };
  }

  /**
   * O extrato do Asaas não traz documento, então a saque para a nossa conta
   * (`TRANSFER` com o nosso nome) é confirmado pelo OUTRO lado: a entrada no
   * Inter de mesmo valor, no mesmo dia ou no seguinte, que o Inter atesta ter
   * vindo do nosso CNPJ (`isSureInternal`) e que o operador não desmarcou.
   * Assim a regra dos dois lados vale também aqui — só que provada pelo banco
   * que recebeu. Inter fora do ar = nada marcado (a pista continua).
   */
  private async asaasTransfersConfirmedByInter(
    lines: StatementLine[],
    period: StatementPeriod,
    company: CompanyLike | null,
  ): Promise<Set<string>> {
    if (!company?.document) return new Set();
    const outflows = lines.filter(
      (l) => l.type === "TRANSFER" && l.amount < 0 && this.looksInternal(l, company),
    );
    if (outflows.length === 0) return new Set();
    try {
      // Um dia a mais no fim: o pix do dia 31 às 23h59 pode cair no dia 1.
      const inter = await this.fetchInter(
        { start: period.start, end: nextCalendarDay(period.end) },
        { withBalance: false, company },
      );
      const notes = await this.repo.notesByKeys(
        "INTER",
        inter.lines.map((l) => l.key),
      );
      const decided = new Map(notes.map((n) => [n.transactionKey, n.internal]));
      // A entrada vale como prova se alguém a marcou como interna OU se o banco
      // atesta o nosso CNPJ e ninguém a desmarcou.
      const confirmed = inter.lines.filter(
        (l) =>
          l.amount > 0 &&
          (decided.get(l.key) ??
            this.isSureInternal(l.amount, inter.parties.get(l.key) ?? null, company)),
      );
      return pairOwnTransfers(outflows, confirmed);
    } catch {
      return new Set();
    }
  }

  /**
   * Transferência entre as nossas contas com CERTEZA — essa entra marcada sem
   * ninguém clicar (o operador ainda pode desmarcar, e a decisão dele fica).
   * Regra do dono: PARTE e CONTRAPARTE têm que ser a própria empresa. A parte
   * é a nossa conta no banco (titular = a empresa): o Inter nem sempre repete o
   * documento do nosso lado (numa entrada não manda o do recebedor), e aí vale
   * o titular da conta. A contraparte precisa vir com documento e ser o nosso
   * CNPJ.
   * Documento, não nome: parecença de nome continua só PISTA
   * (`internalSuggested`), porque um falso positivo tiraria receita do total
   * sem ninguém ver. O Asaas não informa documento no extrato — lá é só pista.
   */
  private isSureInternal(
    amount: number,
    parties: LineParties | null,
    company: CompanyLike | null,
  ): boolean {
    if (!company?.document || !parties || amount === 0) return false;
    const ours = amount > 0 ? parties.payeeDocument : parties.payerDocument;
    const theirs = amount > 0 ? parties.payerDocument : parties.payeeDocument;
    const isUs = (doc: string | null) =>
      documentsMatch(doc, company.document) === true;
    // Nosso lado: o documento que o banco mandou ou, sem ele, o titular da conta.
    return isUs(theirs) && (ours === null || isUs(ours));
  }

  /**
   * A contraparte do lançamento é a própria locadora? Casa por nome/CNPJ no que
   * o banco informou (o Inter traz o titular; o Asaas, só o texto). É PISTA para
   * o operador, nunca decisão: um falso positivo tiraria receita do total sem
   * ninguém ver, então o total só muda quando alguém marca o checkbox.
   */
  private looksInternal(
    line: { originalDescription: string; counterparty: string | null },
    company: CompanyLike | null,
  ): boolean {
    if (!company) return false;
    const text = [line.counterparty, line.originalDescription]
      .filter(Boolean)
      .join(" ");
    return text ? isCompanySelf(text, company) : false;
  }

  private async fetchAsaas(period: StatementPeriod): Promise<RawStatement> {
    const lines: StatementLine[] = [];
    let truncated = false;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { items, hasMore } = await this.asaas.listTransactions({
        offset: page * PAGE,
        limit: PAGE,
        startDate: period.start,
        finishDate: period.end,
      });
      for (const t of items) {
        lines.push({
          key: t.id,
          date: t.date ? t.date.slice(0, 10) : null,
          type: t.type,
          originalDescription: t.description ?? "",
          // O extrato do Asaas não diz quem pagou (a cobrança diz, e ela vive
          // noutra tela) — a coluna fica vazia nesta origem.
          counterparty: null,
          note: null,
          suggestion: null,
          internal: false,
          internalSuggested: false,
          amount: t.value,
          balance: t.balance,
        });
      }
      if (!hasMore) break;
      truncated = page === MAX_PAGES - 1;
    }
    return { lines, truncated, parties: new Map() };
  }

  private async fetchInter(
    period: StatementPeriod,
    opts: { withBalance?: boolean; company?: CompanyLike | null } = {},
  ): Promise<RawStatement> {
    const { items } = await this.bank.getStatement({
      start: period.start,
      end: period.end,
    });
    // Lançamentos idênticos no mesmo dia são distinguidos pela ocorrência — é
    // o que a chave composta usa para não fundir dois pix iguais numa nota só.
    const seen = new Map<string, number>();
    const parties = new Map<string, LineParties>();
    const lines = items.map((t) => {
      const base = interTransactionKey(t, 0);
      const occurrence = seen.get(base) ?? 0;
      seen.set(base, occurrence + 1);
      const title = t.title?.trim() ?? "";
      const detail = t.description?.trim() ?? "";
      const originalDescription =
        detail && detail !== title ? [title, detail].filter(Boolean).join(" — ") : title;
      const key = interTransactionKey(t, occurrence);
      if (t.parties) parties.set(key, t.parties);
      return {
        key,
        date: t.date ? t.date.slice(0, 10) : null,
        type: t.type,
        originalDescription,
        counterparty: counterpartyLabel(
          ownDocumentOff(
            // Saída sem o recebedor no `detalhes`: a descrição do Inter já É o
            // recebedor ("HINOVA PAY…") — melhor que deixar vazio. O documento
            // não vem junto: sem o recebedor, o que sobrou é o do pagador (nós).
            t.operation === "D" && !t.counterparty?.name && detail
              ? { name: detail, document: null }
              : t.counterparty,
            opts.company ?? null,
          ),
        ),
        note: null,
        suggestion: null,
        internal: false,
        internalSuggested: false,
        amount: t.operation === "D" ? -t.amount : t.amount,
        balance: null,
      } satisfies StatementLine;
    });
    // A tela e a planilha mostram o mais recente primeiro, igual ao Asaas.
    // Dentro do dia o Inter JÁ devolve do mais novo para o mais antigo (a ordem
    // do extrato oficial, e a que o saldo corrido precisa) — o sort é estável e
    // a preserva. Não inverter: na 1.24.0 um reverse() trocou essa ordem.
    lines.sort(
      (a, b) =>
        new Date(b.date ?? 0).getTime() - new Date(a.date ?? 0).getTime(),
    );
    const closing =
      opts.withBalance === false ? null : await this.interClosingBalance(period.end);
    return {
      lines: withRunningBalance(lines, closing),
      truncated: false,
      parties,
    };
  }

  /**
   * Saldo no fim do período, âncora do saldo corrido. Período que vai até hoje
   * (ou além) usa o saldo de agora. Falhar aqui não derruba o extrato: a coluna
   * só fica vazia.
   */
  private async interClosingBalance(end: string): Promise<number | null> {
    const today = new Date().toLocaleDateString("en-CA", {
      timeZone: "America/Sao_Paulo",
    });
    try {
      const balance = await this.bank.getBalance(end >= today ? {} : { date: end });
      return balance?.total ?? null;
    } catch {
      return null;
    }
  }

  private columnsFor(source: StatementSourceKind): SpreadsheetColumn[] {
    const origem = source === "ASAAS" ? "Asaas" : "Inter";
    const cols: SpreadsheetColumn[] = [
      { header: "Data", width: 14 },
      { header: "Tipo", width: 22 },
      { header: `Descrição (${origem})`, width: 55 },
      { header: "Descrição", width: 55 },
      { header: "Valor", width: 16, money: true },
      // O contador recebe a linha E a classificação: transferência entre as
      // nossas contas fica visível (o saldo precisa dela) mas já identificada,
      // em vez de ele ter que descobrir sozinho o que é dinheiro de fora.
      { header: "Transferência interna", width: 20 },
    ];
    // Só o Inter devolve quem pagou/recebeu (extrato completo); no Asaas a
    // coluna seria uma fileira de vazios.
    if (source === "INTER") cols.push({ header: "Pagador/Recebedor", width: 40 });
    cols.push({ header: "Saldo", width: 16, money: true });
    return cols;
  }

  /**
   * O fechamento da planilha: entradas, saídas e resultado do período. É a
   * MESMA conta da tela (`summarizeStatement`) — quem confere no sistema e quem
   * recebe o arquivo têm que ver o mesmo número.
   */
  private footerRowsFor(
    source: StatementSourceKind,
    lines: StatementLine[],
    truncated: boolean,
  ): (string | number | null)[][] {
    const totals = summarizeStatement(lines);
    // O rótulo cai na coluna imediatamente à esquerda de "Valor", para o número
    // ficar colado no que ele significa.
    const labelAt = 3;
    const valueAt = 4;
    const width = this.columnsFor(source).length;
    const parcial = truncated ? " (parcial)" : "";
    const row = (label: string, value: number) => {
      const cells: (string | number | null)[] = new Array(width).fill(null);
      cells[labelAt] = label;
      cells[valueAt] = value;
      return cells;
    };
    // Com transferência interna no período os rótulos dizem o que ficou de
    // fora: um total que exclui lançamento sem avisar é pior que total nenhum.
    const hasInternal = totals.internalCount > 0;
    const semInternas = hasInternal ? " (sem transferências internas)" : "";
    const rows = [
      row(`Entradas no período${semInternas}${parcial}`, totals.inflow),
      row(`Saídas no período${semInternas}${parcial}`, -totals.outflow),
      row(`Resultado do período${parcial}`, totals.net),
    ];
    if (hasInternal) {
      rows.push(
        row("Transferências entre contas (entradas)", totals.internalIn),
        row("Transferências entre contas (saídas)", -totals.internalOut),
      );
    }
    return rows;
  }

  private rowsFor(
    source: StatementSourceKind,
    lines: StatementLine[],
  ): (string | number | null)[][] {
    return lines.map((line) => {
      const row: (string | number | null)[] = [
        line.date ? formatBrDate(line.date) : "",
        this.typeLabel(line.type),
        line.originalDescription,
        effectiveDescription(line),
        line.amount,
        line.internal ? "Sim" : "",
      ];
      if (source === "INTER") row.push(line.counterparty ?? "");
      row.push(line.balance);
      return row;
    });
  }
}

/** "2026-09-01" → "01/09/2026" (a planilha é lida por brasileiros). */
function formatBrDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}
