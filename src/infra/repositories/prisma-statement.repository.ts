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
    note: row.note,
    internal: row.internal,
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
      where: { source, transactionKey: { in: keys } },
    });
    return rows.map(toNote);
  }

  /**
   * Texto vazio apaga a linha — não guardamos descrição em branco. Com a marca
   * de transferência interna presente, porém, a linha FICA (só o texto some):
   * nota e marca são dois controles independentes na tela, e limpar um não pode
   * levar o outro junto.
   */
  async saveNote(data: SaveStatementNoteData): Promise<void> {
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
    await this.prisma.statementNote.upsert({
      where: this.key(data),
      create: {
        source: data.source,
        transactionKey: data.transactionKey,
        note: "",
        internal: data.internal,
        transactionDate: data.transactionDate,
        amount: data.amount,
        originalDescription: data.originalDescription,
        createdByUserId: data.createdByUserId,
      },
      update: {
        internal: data.internal,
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
