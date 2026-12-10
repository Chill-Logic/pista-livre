import type {
  PrismaClient,
  StatementExport as StatementExportRow,
  StatementNote as StatementNoteRow,
} from "@prisma/client";
import type {
  StatementExport,
  StatementNote,
  StatementSourceKind,
} from "@/core/statements/statement.entity";
import type {
  CreateStatementExportData,
  DescribedNote,
  MarkAutoInternalData,
  SaveStatementNoteData,
  SetStatementInternalData,
  StatementRepository,
} from "@/core/statements/statement.repository";

/** Date (meia-noite UTC) → "YYYY-MM-DD" (data de calendário, sem deslizar dia). */
function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function toNote(row: StatementNoteRow): StatementNote {
  return {
    id: row.id,
    source: row.source as StatementSourceKind,
    transactionKey: row.transactionKey,
    legacyKey: row.legacyKey,
    note: row.note,
    internal: row.internal,
    internalAuto: row.internalAuto,
    createdByUserId: row.createdByUserId,
    updatedAt: row.updatedAt,
  };
}

function toExport(row: StatementExportRow): StatementExport {
  return {
    id: row.id,
    source: row.source as StatementSourceKind,
    startDate: isoDate(row.startDate),
    endDate: isoDate(row.endDate),
    exportedAt: row.exportedAt,
    fileName: row.fileName,
    storageKey: row.storageKey,
    rowCount: row.rowCount,
    size: row.size,
    createdByUserId: row.createdByUserId,
    createdByName: row.createdByName,
  };
}

export class PrismaStatementRepository implements StatementRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async describedNotes(limit: number): Promise<DescribedNote[]> {
    const rows = await this.prisma.statementNote.findMany({
      where: { note: { not: "" } },
      orderBy: { updatedAt: "desc" },
      take: limit,
    });
    return rows.map((row) => ({
      source: row.source as StatementSourceKind,
      note: row.note,
      transactionDate: row.transactionDate ? isoDate(row.transactionDate) : null,
      amount: row.amount == null ? null : Number(row.amount),
      originalDescription: row.originalDescription,
    }));
  }

  async notesByKeys(
    source: StatementSourceKind,
    keys: string[],
  ): Promise<StatementNote[]> {
    if (keys.length === 0) return [];
    const rows = await this.prisma.statementNote.findMany({
      where: {
        source,
        OR: [{ transactionKey: { in: keys } }, { legacyKey: { in: keys } }],
      },
    });
    return rows.map(toNote);
  }

  /**
   * A nota gravada sob a chave ANTIGA da linha passa para a chave nova (e
   * guarda a antiga em `legacyKey`), antes de qualquer escrita pela chave nova.
   * Sem isso, gravar pela nova criaria uma segunda nota e apagar o texto
   * deixaria a antiga reaparecer. Só quando ainda não há nota sob a nova.
   */
  private async adoptLegacy(data: {
    source: StatementSourceKind;
    transactionKey: string;
    legacyKey: string | null;
  }): Promise<void> {
    if (!data.legacyKey || data.legacyKey === data.transactionKey) return;
    if (await this.find(data)) return;
    await this.prisma.statementNote.updateMany({
      where: { source: data.source, transactionKey: data.legacyKey },
      data: { transactionKey: data.transactionKey, legacyKey: data.legacyKey },
    });
  }

  async markAutoInternal(data: MarkAutoInternalData): Promise<void> {
    if (data.noteIds.length > 0) {
      await this.prisma.statementNote.updateMany({
        where: { id: { in: data.noteIds }, internal: null },
        data: { internal: true, internalAuto: true },
      });
    }
    if (data.create.length > 0) {
      // skipDuplicates: two readings at once must not fail one another.
      await this.prisma.statementNote.createMany({
        data: data.create.map((line) => ({
          source: line.source,
          transactionKey: line.transactionKey,
          legacyKey: line.legacyKey,
          note: "",
          internal: true,
          internalAuto: true,
          transactionDate: line.transactionDate,
          amount: line.amount,
          originalDescription: line.originalDescription,
          createdByUserId: null,
        })),
        skipDuplicates: true,
      });
    }
  }

  /**
   * Texto vazio apaga a linha — não guardamos descrição em branco. Com a marca
   * de transferência interna presente, porém, a linha FICA (só o texto some):
   * nota e marca são dois controles independentes na tela, e limpar um não pode
   * levar o outro junto.
   */
  async saveNote(data: SaveStatementNoteData): Promise<void> {
    await this.adoptLegacy(data);
    if (!data.note) {
      const existing = await this.find(data);
      if (!existing) return;
      // Só apaga se também não há classificação: "não é interna" (false) é uma
      // decisão do operador e tem que sobreviver à marcação automática.
      if (existing.internal === null) {
        await this.prisma.statementNote.delete({ where: { id: existing.id } });
        return;
      }
      await this.prisma.statementNote.update({
        where: { id: existing.id },
        data: { note: "" },
      });
      return;
    }

    await this.prisma.statementNote.upsert({
      where: this.key(data),
      create: {
        source: data.source,
        transactionKey: data.transactionKey,
        legacyKey: data.legacyKey,
        note: data.note,
        transactionDate: data.transactionDate,
        amount: data.amount,
        originalDescription: data.originalDescription,
        createdByUserId: data.createdByUserId,
      },
      update: {
        note: data.note,
        transactionDate: data.transactionDate,
        amount: data.amount,
        originalDescription: data.originalDescription,
      },
    });
  }

  /**
   * Marca/desmarca a transferência interna. Desmarcar GRAVA `false` (não apaga):
   * o extrato marca sozinho a transferência certa (mesmo CNPJ), e sem o registro
   * a marca voltaria na próxima consulta, desfazendo a decisão do operador.
   */
  async setInternal(data: SetStatementInternalData): Promise<void> {
    await this.adoptLegacy(data);
    await this.prisma.statementNote.upsert({
      where: this.key(data),
      create: {
        source: data.source,
        transactionKey: data.transactionKey,
        legacyKey: data.legacyKey,
        note: "",
        internal: data.internal,
        transactionDate: data.transactionDate,
        amount: data.amount,
        originalDescription: data.originalDescription,
        createdByUserId: data.createdByUserId,
      },
      update: {
        internal: data.internal,
        // A person decided: the mark is theirs now, not the system's.
        internalAuto: false,
        transactionDate: data.transactionDate,
        amount: data.amount,
        originalDescription: data.originalDescription,
      },
    });
  }

  private key(data: { source: StatementSourceKind; transactionKey: string }) {
    return {
      source_transactionKey: {
        source: data.source,
        transactionKey: data.transactionKey,
      },
    };
  }

  private find(data: { source: StatementSourceKind; transactionKey: string }) {
    return this.prisma.statementNote.findUnique({ where: this.key(data) });
  }

  async listExports(limit: number): Promise<StatementExport[]> {
    const rows = await this.prisma.statementExport.findMany({
      orderBy: { exportedAt: "desc" },
      take: limit,
    });
    return rows.map(toExport);
  }

  async findExportById(id: string): Promise<StatementExport | null> {
    const row = await this.prisma.statementExport.findUnique({ where: { id } });
    return row ? toExport(row) : null;
  }

  async createExport(
    data: CreateStatementExportData,
  ): Promise<StatementExport> {
    const row = await this.prisma.statementExport.create({ data });
    return toExport(row);
  }

  async deleteExport(id: string): Promise<void> {
    await this.prisma.statementExport.delete({ where: { id } });
  }
}
