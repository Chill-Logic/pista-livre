import Link from "next/link";
import { ArrowLeft, Download, FileText } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { Input } from "@/components/atoms/input";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { StatementSourceTabs } from "@/components/molecules/statement-source-tabs";
import { StatementNoteInput } from "@/components/molecules/statement-note-input";
import { StatementInternalToggle } from "@/components/molecules/statement-internal-toggle";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { StatementExportDialog } from "@/components/organisms/statement-export-dialog";
import { container } from "@/infra/container";
import { requireStaff } from "@/lib/staff-auth";
import {
  formatBytes,
  formatCalendarDate,
  formatCurrency,
  formatDateTime,
} from "@/lib/format";
import { statementSourceLabel, transactionTypeLabel } from "@/lib/labels";
import { statementSourceSlug } from "@/core/statements/statement.entity";
import type { StatementSourceKind } from "@/core/statements/statement.entity";
import {
  deleteStatementExportAction,
  exportStatementAction,
  saveStatementNoteAction,
  setStatementInternalAction,
} from "./actions";

export const dynamic = "force-dynamic";

/** YYYY-MM-DD (servidor roda em UTC). */
function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseSource(value: string | undefined): StatementSourceKind {
  return value?.toLowerCase() === "inter" ? "INTER" : "ASAAS";
}

/**
 * Etapa 1 da exportação: conferir o extrato de cada origem e DESCREVER os
 * lançamentos. O extrato vem ao vivo (read-through); a descrição que se escreve
 * aqui é nossa e fica guardada, casada pela chave da transação — então ela
 * continua lá na próxima consulta e na planilha exportada.
 */
export default async function ExtratoPage({
  searchParams,
}: {
  searchParams: Promise<{ fonte?: string; inicio?: string; fim?: string }>;
}) {
  await requireStaff();
  const { fonte, inicio, fim } = await searchParams;
  const source = parseSource(fonte);

  const today = new Date();
  const start = inicio || isoDate(new Date(today.getTime() - 30 * 86400000));
  const end = fim || isoDate(today);

  const [view, exports] = await Promise.all([
    container.statements.load(source, { start, end }),
    container.statements.listExports(30),
  ]);

  const described = view.lines.filter((l) => l.note).length;
  const isInter = source === "INTER";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2 mb-1">
            <Link href="/gestao/financeiro">
              <ArrowLeft className="mr-1 h-4 w-4" /> Financeiro
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">Exportar extrato</h1>
          <p className="text-sm text-muted-foreground">
            Confira os lançamentos, descreva o que precisar e exporte a planilha.
            As descrições ficam salvas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isInter ? (
            <Button asChild variant="outline">
              <a
                href={`/api/finance/export?inicio=${start}&fim=${end}`}
                target="_blank"
                rel="noreferrer"
              >
                <FileText className="mr-1 h-4 w-4" /> PDF oficial do banco
              </a>
            </Button>
          ) : null}
          <StatementExportDialog
            action={exportStatementAction}
            inicio={start}
            fim={end}
          />
        </div>
      </div>

      <Card>
        <CardHeader className="gap-3 space-y-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <StatementSourceTabs active={source} inicio={start} fim={end} />
            <form className="flex flex-wrap items-end gap-3">
              <input
                type="hidden"
                name="fonte"
                value={statementSourceSlug(source)}
              />
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">De</span>
                <Input
                  type="date"
                  name="inicio"
                  defaultValue={start}
                  className="w-auto"
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">Até</span>
                <Input
                  type="date"
                  name="fim"
                  defaultValue={end}
                  className="w-auto"
                />
              </label>
              <Button type="submit" variant="outline">
                Filtrar
              </Button>
            </form>
          </div>
          <p className="text-xs text-muted-foreground">
            {statementSourceLabel(source)} · {formatCalendarDate(start)} a{" "}
            {formatCalendarDate(end)} · {view.lines.length} lançamento(s)
            {described > 0 ? ` · ${described} descrito(s)` : ""}
            {view.truncated
              ? " · período muito grande, só as primeiras 5.000 linhas"
              : ""}
          </p>
        </CardHeader>
        <CardContent>
          {view.error ? (
            <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
              {view.error}
            </p>
          ) : view.lines.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhuma movimentação no período.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[110px]">Data</TableHead>
                    <TableHead className="w-[150px]">Tipo</TableHead>
                    <TableHead>
                      Descrição ({statementSourceLabel(source)})
                    </TableHead>
                    <TableHead className="w-[320px]">Descrição</TableHead>
                    <TableHead className="w-[90px] text-center" title="Transferência entre as nossas contas — fica fora do faturamento e do gasto">
                      Interna
                    </TableHead>
                    <TableHead className="w-[130px] text-right">Valor</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {view.lines.map((line) => (
                    <TableRow key={line.key}>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {line.date ? formatCalendarDate(line.date) : "—"}
                      </TableCell>
                      <TableCell className="text-sm">
                        {transactionTypeLabel(line.type)}
                      </TableCell>
                      <TableCell className="text-sm">
                        {line.originalDescription || "—"}
                        {/* Quem pagou/recebeu, quando o banco informa (extrato
                            completo do Inter). Fica numa linha própria, e não
                            emendado na descrição da origem: aquele texto é a
                            prova do banco e também compõe a chave da nota. */}
                        {line.counterparty ? (
                          <span className="block text-xs text-muted-foreground">
                            {line.counterparty}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <StatementNoteInput
                          action={saveStatementNoteAction}
                          source={source}
                          transactionKey={line.key}
                          date={line.date}
                          amount={line.amount}
                          originalDescription={line.originalDescription}
                          note={line.note}
                          suggestion={line.suggestion}
                        />
                      </TableCell>
                      <TableCell>
                        <StatementInternalToggle
                          action={setStatementInternalAction}
                          source={source}
                          transactionKey={line.key}
                          date={line.date}
                          amount={line.amount}
                          originalDescription={line.originalDescription}
                          internal={line.internal}
                          suggested={line.internalSuggested}
                        />
                      </TableCell>
                      {/* Interna continua visível (o saldo precisa dela), mas
                          esmaecida: não é faturamento nem gasto. */}
                      <TableCell
                        className={`whitespace-nowrap text-right font-medium tabular-nums ${
                          line.internal
                            ? "text-muted-foreground"
                            : line.amount < 0
                              ? "text-destructive"
                              : ""
                        }`}
                      >
                        {formatCurrency(line.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                {/* Fechamento do período: entrou, saiu e o que sobrou NESTA
                    origem. Transferência entre as nossas contas sai de um
                    extrato e entra no outro — cada aba responde pela sua. */}
                <TableFooter>
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={5} className="text-sm">
                      Entradas no período
                      {view.totals.internalCount > 0
                        ? " (sem transferências internas)"
                        : ""}
                      {view.truncated ? " (parcial)" : ""}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums text-success-foreground">
                      {formatCurrency(view.totals.inflow)}
                    </TableCell>
                  </TableRow>
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={5} className="text-sm">
                      Saídas no período
                      {view.totals.internalCount > 0
                        ? " (sem transferências internas)"
                        : ""}
                      {view.truncated ? " (parcial)" : ""}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums text-destructive">
                      {formatCurrency(-view.totals.outflow)}
                    </TableCell>
                  </TableRow>
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={5} className="text-sm font-semibold">
                      Resultado do período{view.truncated ? " (parcial)" : ""}
                    </TableCell>
                    <TableCell
                      className={`whitespace-nowrap text-right font-semibold tabular-nums ${
                        view.totals.net < 0
                          ? "text-destructive"
                          : "text-success-foreground"
                      }`}
                    >
                      {formatCurrency(view.totals.net)}
                    </TableCell>
                  </TableRow>
                  {/* Dinheiro trocando de bolso: fica fora do resultado, mas
                      aparece — some do total sem dizer seria pior. */}
                  {view.totals.internalCount > 0 ? (
                    <>
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          colSpan={5}
                          className="text-sm font-normal text-muted-foreground"
                        >
                          Transferências entre as nossas contas (
                          {view.totals.internalCount}) · entrou
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right font-normal tabular-nums text-muted-foreground">
                          {formatCurrency(view.totals.internalIn)}
                        </TableCell>
                      </TableRow>
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          colSpan={5}
                          className="text-sm font-normal text-muted-foreground"
                        >
                          Transferências entre as nossas contas · saiu
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right font-normal tabular-nums text-muted-foreground">
                          {formatCurrency(-view.totals.internalOut)}
                        </TableCell>
                      </TableRow>
                    </>
                  ) : null}
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Histórico — o arquivo entregue continua guardado, idêntico */}
      <Card>
        <CardHeader>
          <CardTitle>Exportações</CardTitle>
          <p className="text-xs text-muted-foreground">
            Toda planilha gerada fica salva com o nome que recebeu. Baixar de
            novo entrega o MESMO arquivo — não uma consulta nova ao banco.
          </p>
        </CardHeader>
        <CardContent>
          {exports.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Nenhuma exportação ainda.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Arquivo</TableHead>
                    <TableHead className="w-[110px]">Origem</TableHead>
                    <TableHead className="w-[190px]">Período</TableHead>
                    <TableHead className="w-[170px]">Exportado em</TableHead>
                    <TableHead className="w-[150px]">Por</TableHead>
                    <TableHead className="w-[110px] text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {exports.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-sm">
                        <a
                          href={`/api/finance/exports/${item.id}`}
                          className="break-all underline underline-offset-2"
                        >
                          {item.fileName}
                        </a>
                        <span className="block text-xs text-muted-foreground">
                          {item.rowCount} lançamento(s) · {formatBytes(item.size)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="neutral">
                          {statementSourceLabel(item.source)}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {formatCalendarDate(item.startDate)} a{" "}
                        {formatCalendarDate(item.endDate)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {formatDateTime(item.exportedAt)}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {item.createdByName ?? "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          <Button asChild variant="ghost" size="sm">
                            <a
                              href={`/api/finance/exports/${item.id}`}
                              download={item.fileName}
                              title="Baixar"
                            >
                              <Download className="h-4 w-4" />
                            </a>
                          </Button>
                          <ConfirmActionButton
                            action={deleteStatementExportAction}
                            hidden={{ id: item.id }}
                            title="Excluir esta exportação?"
                            description="A planilha some do histórico e o arquivo é apagado. O extrato e as descrições não são afetados."
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
