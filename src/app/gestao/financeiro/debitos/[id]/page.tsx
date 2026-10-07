import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/atoms/badge";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { ChargeAttachments } from "@/components/molecules/charge-attachments";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { DocumentsList } from "@/components/organisms/documents-list";
import { DebtFormDialog } from "@/components/organisms/debt-form-dialog";
import { DebtPaymentDialog } from "@/components/organisms/debt-payment-dialog";
import { container } from "@/infra/container";
import { isNotFoundError } from "@/core/shared/errors";
import { FILE_ACCEPT } from "@/core/documents/document.entity";
import {
  debtInstallments,
  debtMonthlyCost,
  debtRemainingInstallments,
  isRecurringInterest,
  paidBarcodes,
  lendersLabel,
  nextDueDate,
  paymentAmortization,
  type DebtLender,
  type DebtWithBalance,
} from "@/core/debts/debt.entity";
import {
  formatCalendarDate,
  formatCurrency,
  formatDateTime,
} from "@/lib/format";
import {
  todayCalendarInBrasilia,
  todayISOInBrasilia,
} from "@/core/shared/date";
import {
  debtInstallmentStatusLabel,
  debtKindLabel,
  debtLenderTypeLabel,
} from "@/lib/labels";
import {
  debtInterestLabel,
  debtStatusBadge,
  debtVehicleOptions,
  interestPerPeriod,
  openInstallments,
} from "@/lib/debt-view";
import { deleteDebtAction, deleteDebtPaymentAction } from "../../debt-actions";

export const dynamic = "force-dynamic";

/** YYYY-MM-DD para o form de edição (datas de calendário vivem em UTC). */
function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Link para a ficha do credor, quando ele é alguém da base. */
function lenderHref(lender: DebtLender): string | null {
  if (lender.customerId) return `/gestao/clientes/${lender.customerId}`;
  if (lender.supplierId) return `/gestao/fornecedores/${lender.supplierId}`;
  if (lender.userId) return `/gestao/usuarios/${lender.userId}`;
  return null;
}

/**
 * Tela de uma dívida da empresa: o empréstimo inteiro num lugar só — quanto
 * pegamos, de quem, como os juros correm, o que já devolvemos (pagamento a
 * pagamento, com os comprovantes) e os papéis que o formalizam.
 *
 * O card do Financeiro é a lista (visão de carteira); aqui mora o detalhe.
 */
export default async function DebtDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let debt: DebtWithBalance;
  try {
    debt = await container.debts.getById(id);
  } catch (error) {
    // Pelo código, não por instanceof: a classe não atravessa os bundles.
    if (isNotFoundError(error)) notFound();
    throw error;
  }

  const [
    debtDocs,
    debtCategories,
    paymentDocs,
    paymentCategories,
    customerPage,
    suppliers,
    users,
    vehicles,
  ] = await Promise.all([
    container.documents.listByOwner("DEBT", id),
    container.documentCategories.listForOwner("DEBT"),
    container.documents.listByOwnerIds(
      "DEBT_PAYMENT",
      debt.payments.map((p) => p.id),
    ),
    container.documentCategories.listForOwner("DEBT_PAYMENT"),
    container.customers.list({ page: 1, pageSize: 100 }),
    container.suppliers.list(),
    container.users.list(),
    container.vehicles.listAll(),
  ]);

  const attachmentsByPayment: Record<string, typeof paymentDocs> = {};
  for (const doc of paymentDocs) {
    (attachmentsByPayment[doc.ownerId] ??= []).push(doc);
  }
  const userName = (userId: string | null) =>
    userId ? (users.find((u) => u.id === userId)?.name ?? null) : null;

  const b = debt.balance;
  const title = lendersLabel(debt.lenders);
  // "Hoje" é o dia da locadora, não o relógio UTC do servidor: às 21h o
  // `new Date()` já estaria em amanhã e uma parcela que vence hoje apareceria
  // vencida.
  const todayDate = todayCalendarInBrasilia();
  const todayISO = todayISOInBrasilia();
  const installments = debtInstallments(debt, b, todayDate);
  // O que vence numa parcelada é a PRÓXIMA parcela em aberto, não a data
  // combinada (que é a 1ª parcela e está quase sempre no passado) — senão todo
  // plano em dia apareceria atrasado aqui, enquanto o card do Financeiro, que
  // já usava `nextDueDate`, diria o contrário sobre a mesma dívida.
  const nextDue = nextDueDate(debt, b, todayDate);
  const overdue = !b.settled && nextDue != null && nextDue < todayDate;
  const status = debtStatusBadge(debt, b, overdue);
  const vehicle = debt.vehicleId
    ? (vehicles.find((v) => v.id === debt.vehicleId) ?? null)
    : null;
  // O que a projeção lê desta dívida — as MESMAS funções que alimentam o
  // relatório, para a tela não contar outra história.
  const monthlyCost = debtMonthlyCost(debt, b);
  const remaining = debtRemainingInstallments(debt, b, todayDate);
  const progress = b.total > 0 ? Math.min((b.paid / b.total) * 100, 100) : 0;
  const interestLine = debtInterestLabel(debt, b);

  const info: [string, React.ReactNode][] = [
    [
      debt.lenders.length > 1 ? "Credores" : "Credor",
      <span key="l" className="flex flex-col gap-0.5">
        {debt.lenders.map((lender) => {
          const href = lenderHref(lender);
          return (
            <span key={lender.id} className="flex items-center gap-2">
              {href ? (
                <Link href={href} className="hover:text-primary">
                  {lender.name}
                </Link>
              ) : (
                lender.name
              )}
              <Badge variant="neutral">{debtLenderTypeLabel(lender.type)}</Badge>
            </span>
          );
        })}
      </span>,
    ],
    ["Natureza", debtKindLabel(debt.kind)],
    [
      "Veículo",
      vehicle ? (
        <Link
          key="v"
          href={`/gestao/veiculos/${vehicle.id}`}
          className="hover:text-primary"
        >
          {vehicle.brand.name} {vehicle.model.name} ·{" "}
          <span className="font-mono">{vehicle.plate}</span>
        </Link>
      ) : (
        "— (dívida da empresa)"
      ),
    ],
    [
      "Custo mensal",
      debt.countsAsCost ? (
        <span key="c">
          {formatCurrency(monthlyCost)}/mês na projeção
          {remaining > 0 ? ` · ${remaining}x restante(s)` : " · já paga"}
        </span>
      ) : (
        "Fora da projeção"
      ),
    ],
    ["Pegamos em", formatCalendarDate(debt.borrowedAt)],
    [
      debt.installments > 1 ? "1ª parcela" : "Combinado para pagar",
      debt.dueDate ? formatCalendarDate(debt.dueDate) : "—",
    ],
    [
      "Parcelas",
      debt.installments > 1
        ? `${debt.installments}x · ${installments.filter((i) => i.status === "PAID").length} paga(s)`
        : "À vista",
    ],
    ["Juros", interestLine],
    ["Registrado por", userName(debt.createdByUserId) ?? "—"],
    ["Registrado em", formatDateTime(debt.createdAt)],
    [
      "Último pagamento",
      b.lastPaymentAt ? formatCalendarDate(b.lastPaymentAt) : "—",
    ],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/gestao/financeiro">← Financeiro</Link>
          </Button>
          <h1 className="text-2xl font-bold">{title}</h1>
          <Badge variant="neutral">{debtKindLabel(debt.kind)}</Badge>
          {[...new Set(debt.lenders.map((l) => l.type))].map((t) => (
            <Badge key={t} variant="neutral">
              {debtLenderTypeLabel(t)}
            </Badge>
          ))}
          <Badge variant={status.variant}>{status.label}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {b.settled ? null : (
            <DebtPaymentDialog
              debtId={debt.id}
              lenderName={title}
              outstanding={b.outstanding}
              categories={paymentCategories}
              installments={openInstallments(installments)}
              paidBarcodes={paidBarcodes(debt)}
            />
          )}
          <DebtFormDialog
            customers={customerPage.items.map((c) => ({
              id: c.id,
              name: c.name,
            }))}
            suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
            staff={users.map((u) => ({ id: u.id, name: u.name }))}
            vehicles={debtVehicleOptions(vehicles)}
            editTriggerLabel="Editar"
            debt={{
              id: debt.id,
              lenders: debt.lenders.map((l) => ({
                type: l.type,
                customerId: l.customerId ?? "",
                supplierId: l.supplierId ?? "",
                userId: l.userId ?? "",
                name: l.name,
              })),
              kind: debt.kind,
              vehicleId: debt.vehicleId,
              countsAsCost: debt.countsAsCost,
              principal: debt.principal,
              interestPercent: debt.interestPercent,
              interestPeriod: debt.interestPeriod,
              interestMode: debt.interestMode,
              interestBase: debt.interestBase,
              borrowedAt: isoDate(debt.borrowedAt),
              dueDate: debt.dueDate ? isoDate(debt.dueDate) : null,
              installments: debt.installments,
              notes: debt.notes,
            }}
          />
          <ConfirmActionButton
            action={deleteDebtAction}
            hidden={{ id: debt.id, returnTo: "/gestao/financeiro" }}
            title="Excluir este empréstimo?"
            description={`Apaga a dívida com ${title}, os ${debt.payments.length} pagamento(s) lançados e todos os anexos. Não pode ser desfeito.`}
            triggerLabel="Excluir"
          />
        </div>
      </div>

      {/* Quanto se deve hoje */}
      <Card>
        <CardHeader>
          <CardTitle>Saldo</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Pegamos</p>
              <p className="text-xl font-bold">{formatCurrency(b.principal)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Juros</p>
              <p className="text-xl font-bold">{formatCurrency(b.interest)}</p>
              <p className="text-xs text-muted-foreground">{interestLine}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Total a devolver</p>
              <p className="text-xl font-bold">{formatCurrency(b.total)}</p>
              <p className="text-xs text-muted-foreground">
                {formatCurrency(b.paid)} já devolvido(s)
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {b.settled ? "Pago" : "Falta"}
              </p>
              <p
                className={`text-xl font-bold ${b.settled ? "" : "text-destructive"}`}
              >
                {formatCurrency(b.settled ? b.paid : b.outstanding)}
              </p>
              {/* Só anunciamos um valor fixo por período quando ele É fixo:
                  juros simples sobre o valor emprestado. Composto muda a cada
                  período, e sobre o saldo devedor muda a cada pagamento. */}
              {!b.settled &&
              isRecurringInterest(debt) &&
              debt.interestMode === "SIMPLE" &&
              debt.interestBase === "PRINCIPAL" ? (
                <p className="text-xs text-muted-foreground">
                  sobe {formatCurrency(interestPerPeriod(debt))}{" "}
                  {debt.interestPeriod === "YEARLY" ? "por ano" : "por mês"}
                </p>
              ) : null}
            </div>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
            role="presentation"
          >
            <div
              className={`h-full rounded-full ${b.settled ? "bg-success" : "bg-primary"}`}
              style={{ width: `${progress}%` }}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Detalhes</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {info.map(([label, value], i) => (
              <div key={i}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {debt.notes ? (
            <div className="mt-4">
              <dt className="text-xs text-muted-foreground">Observação</dt>
              <dd className="whitespace-pre-wrap text-sm">{debt.notes}</dd>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* O combinado em parcelas (plano derivado do total ÷ parcelas) */}
      {installments.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>Parcelas</CardTitle>
            <p className="text-xs text-muted-foreground">
              {debt.installments}x a partir de{" "}
              {formatCalendarDate(debt.dueDate!)}, de mês em mês. É o combinado:
              os pagamentos lançados vão cobrindo as parcelas em ordem
              {isRecurringInterest(debt)
                ? " — e, como os juros ainda correm, os valores são os de hoje."
                : "."}
            </p>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border rounded-md border">
              {installments.map((parcel) => (
                <li
                  key={parcel.number}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <span className="text-sm">
                    <span className="font-medium">
                      {parcel.number}/{installments.length}
                    </span>
                    <span className="text-muted-foreground">
                      {" · "}
                      {formatCalendarDate(parcel.dueDate)}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    {parcel.status === "PARTIAL" ? (
                      <span className="text-xs text-muted-foreground">
                        {formatCurrency(parcel.paid)} de{" "}
                        {formatCurrency(parcel.amount)}
                      </span>
                    ) : (
                      <span className="text-sm font-medium tabular-nums">
                        {formatCurrency(parcel.amount)}
                      </span>
                    )}
                    <Badge
                      variant={
                        parcel.status === "PAID"
                          ? "success"
                          : parcel.status === "OVERDUE"
                            ? "destructive"
                            : parcel.status === "PARTIAL"
                              ? "warning"
                              : "neutral"
                      }
                    >
                      {debtInstallmentStatusLabel(parcel.status)}
                    </Badge>
                    {parcel.status === "PAID" || b.settled ? null : (
                      <DebtPaymentDialog
                        debtId={debt.id}
                        lenderName={title}
                        outstanding={b.outstanding}
                        categories={paymentCategories}
                        paidBarcodes={paidBarcodes(debt)}
                        triggerLabel="Pagar"
                        subject={`Parcela ${parcel.number}/${installments.length}`}
                        // O que falta NESTA parcela (uma parcial já abatida
                        // não é cobrada de novo), nunca mais que o saldo.
                        defaultAmount={Math.min(
                          Math.round((parcel.amount - parcel.paid) * 100) / 100,
                          b.outstanding,
                        )}
                        // "A data certa": a parcela vencida foi paga no dia em
                        // que venceu (registro retroativo, o caso comum); a que
                        // ainda não venceu só pode estar sendo paga hoje.
                        defaultPaidAt={
                          parcel.dueDate < todayDate
                            ? isoDate(parcel.dueDate)
                            : todayISO
                        }
                        earlierOpenCount={
                          installments.filter(
                            (p) =>
                              p.number < parcel.number && p.status !== "PAID",
                          ).length
                        }
                      />
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {/* O que já devolvemos, pagamento a pagamento */}
      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Pagamentos</CardTitle>
            <p className="text-xs text-muted-foreground">
              {debt.payments.length} lançamento(s) · {formatCurrency(b.paid)} de{" "}
              {formatCurrency(b.total)} abatidos
              {b.surcharge > 0
                ? ` · ${formatCurrency(b.surcharge)} em multa/juros (saiu do caixa, não abateu)`
                : ""}
              {b.discount > 0
                ? ` · ${formatCurrency(b.discount)} de desconto`
                : ""}
            </p>
          </div>
          {b.settled ? null : (
            <DebtPaymentDialog
              debtId={debt.id}
              lenderName={title}
              outstanding={b.outstanding}
              categories={paymentCategories}
              installments={openInstallments(installments)}
              paidBarcodes={paidBarcodes(debt)}
            />
          )}
        </CardHeader>
        <CardContent>
          {debt.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum pagamento lançado ainda.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-md border">
              {debt.payments.map((p) => (
                <li key={p.id} className="p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium tabular-nums">
                        {formatCurrency(p.amount)}
                        <span className="font-normal text-muted-foreground">
                          {" · "}
                          {formatCalendarDate(p.paidAt)}
                        </span>
                      </p>
                      {/* Só aparece quando o que saiu difere do que abateu —
                          no lançamento normal os dois são o mesmo número. */}
                      {p.surcharge > 0 || p.discount > 0 ? (
                        <p className="text-xs text-warning-foreground">
                          {formatCurrency(paymentAmortization(p))} abateram a
                          dívida
                          {p.surcharge > 0
                            ? ` · ${formatCurrency(p.surcharge)} de multa/juros`
                            : ""}
                          {p.discount > 0
                            ? ` · ${formatCurrency(p.discount)} de desconto`
                            : ""}
                        </p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {[p.notes, userName(p.createdByUserId)]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </p>
                    </div>
                    <ConfirmActionButton
                      action={deleteDebtPaymentAction}
                      hidden={{ paymentId: p.id }}
                      title="Excluir este pagamento?"
                      description={`O saldo da dívida volta a incluir ${formatCurrency(paymentAmortization(p))}. Os comprovantes anexados saem junto.`}
                    />
                  </div>
                  {/* Comprovante costuma chegar depois do dinheiro — anexar
                      segue liberado mesmo com a dívida quitada. */}
                  <ChargeAttachments
                    ownerType="DEBT_PAYMENT"
                    paymentId={p.id}
                    documents={attachmentsByPayment[p.id] ?? []}
                    categories={paymentCategories}
                  />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Os papéis do empréstimo em si */}
      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Documentos do empréstimo</CardTitle>
            <p className="text-xs text-muted-foreground">
              Contrato de mútuo, nota promissória, comprovante da entrada.
            </p>
          </div>
          <DocumentUploadDialog
            ownerType="DEBT"
            ownerId={debt.id}
            categories={debtCategories}
            accept={FILE_ACCEPT}
            allowSignable={false}
            buttonLabel="Anexar documentos"
          />
        </CardHeader>
        <CardContent>
          <DocumentsList
            documents={debtDocs}
            ownerType="DEBT"
            ownerId={debt.id}
            categories={debtCategories}
          />
        </CardContent>
      </Card>
    </div>
  );
}
