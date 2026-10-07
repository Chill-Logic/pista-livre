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
  SaveStatementNoteData,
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

  /** Texto vazio apaga a linha — não guardamos descrição em branco. */
  async saveNote(data: SaveStatementNoteData): Promise<void> {
    const where = {
      source_transactionKey: {
        source: data.source,
        transactionKey: data.transactionKey,
      },
    };

    if (!data.note) {
      await this.prisma.statementNote.deleteMany({
        where: { source: data.source, transactionKey: data.transactionKey },
      });
      return;
    }

    await this.prisma.statementNote.upsert({
      where,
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
