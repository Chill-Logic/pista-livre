import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { ReimbursementStatusBadge } from "@/components/molecules/reimbursement-status-badge";
import { ReimbursementsLiveRefresh } from "@/components/molecules/reimbursements-live-refresh";
import { PollingRefresh } from "@/components/molecules/polling-refresh";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { ReimbursementReviewActions } from "@/components/organisms/reimbursement-review-actions";
import { ReimbursementSyncButton } from "@/components/molecules/reimbursement-sync-button";
import { container } from "@/infra/container";
import { syncReimbursementStatusAction } from "./actions";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { pixKeyTypeLabel } from "@/lib/labels";
import type { ReimbursementRequest } from "@/core/reimbursements/reimbursement.entity";

export const dynamic = "force-dynamic";

interface Attachment {
  url: string;
  filename: string;
}

function RequestRow({
  r,
  review,
  attachments = [],
}: {
  r: ReimbursementRequest;
  review?: boolean;
  attachments?: Attachment[];
}) {
  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {formatCurrency(r.amount)}
            <span className="text-muted-foreground">
              {" · "}
              {r.customerName ?? "Cliente"}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            {formatDateTime(r.createdAt)}
            {r.rentalCode ? (
              <>
                {" · "}
                <Link
                  href={`/gestao/locacoes`}
                  className="font-mono hover:underline"
                >
                  {r.rentalCode}
                </Link>
              </>
            ) : null}
          </p>
        </div>
        {review ? (
          <ReimbursementReviewActions
            id={r.id}
            amount={r.amount}
            pixKey={r.pixKey}
            pixKeyType={r.pixKeyType}
            attachments={attachments}
          />
        ) : (
          <div className="flex flex-col items-end gap-1">
            <ReimbursementStatusBadge status={r.status} />
            {r.status === "APPROVED" && r.transferId ? (
              <ReimbursementSyncButton
                id={r.id}
                action={syncReimbursementStatusAction}
              />
            ) : null}
          </div>
        )}
      </div>

      <p className="text-sm">{r.reason}</p>
      <p className="text-xs text-muted-foreground">
        Destino:{" "}
        {r.pixOwnerName ? (
          <>
            <strong>{r.pixOwnerName}</strong> ·{" "}
          </>
        ) : null}
        {pixKeyTypeLabel(r.pixKeyType)} · {r.pixKey}
        {r.pixOwnerName ? " · ✓ validado" : ""}
      </p>
      {attachments.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Anexos:</span>
          {attachments.map((a) => (
            <FileViewDownload key={a.url} url={a.url} filename={a.filename} />
          ))}
        </div>
      ) : null}
      {r.staffNote ? (
        <p className="text-xs text-destructive">Recusado: {r.staffNote}</p>
      ) : null}
    </li>
  );
}

export default async function ReimbursementsPage() {
  // Auto-liquida reembolsos ainda processando (readback) — sem depender do webhook.
  await container.reimbursements.reconcilePending();
  const all = await container.reimbursements.listAll();
  const pending = all.filter((r) => r.status === "PENDING");
  const history = all.filter((r) => r.status !== "PENDING");

  // Comprovantes que o staff confere antes de pagar. Vêm de dois lugares: o
  // anexo do PRÓPRIO pedido (o cliente pode mandar no modal) e, quando o pedido
  // nasceu de uma manutenção, os recibos daquela manutenção.
  const attachmentsByRequest = new Map<string, Attachment[]>();
  await Promise.all(
    all.map(async (r) => {
      const docs = await container.documents.listByOwner("REIMBURSEMENT", r.id);
      attachmentsByRequest.set(
        r.id,
        docs.map((d) => ({ url: d.url, filename: d.filename })),
      );
    }),
  );

  const maintenanceIds = [
    ...new Set(
      all.map((r) => r.maintenanceId).filter((v): v is string => Boolean(v)),
    ),
  ];
  const attachmentsByMaintenance = new Map<string, Attachment[]>();
  await Promise.all(
    maintenanceIds.map(async (mid) => {
      const docs = await container.documents.listByOwner("MAINTENANCE", mid);
      attachmentsByMaintenance.set(
        mid,
        docs.map((d) => ({ url: d.url, filename: d.filename })),
      );
    }),
  );
  const attachmentsFor = (r: ReimbursementRequest): Attachment[] => [
    ...(attachmentsByRequest.get(r.id) ?? []),
    ...(r.maintenanceId
      ? (attachmentsByMaintenance.get(r.maintenanceId) ?? [])
      : []),
  ];

  const hasProcessing = all.some((r) => r.status === "APPROVED");

  return (
    <div className="space-y-6">
      <ReimbursementsLiveRefresh />
      <PollingRefresh active={hasProcessing} />

      <div>
        <h1 className="text-2xl font-bold">Reembolsos</h1>
        <p className="text-sm text-muted-foreground">
          Solicitações de devolução (pix) feitas pelos clientes no portal.
          Aprovar dispara a transferência.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Aguardando análise ({pending.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma solicitação pendente.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {pending.map((r) => (
                <RequestRow
                  key={r.id}
                  r={r}
                  review
                  attachments={attachmentsFor(r)}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Histórico</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma solicitação analisada ainda.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {history.map((r) => (
                <RequestRow key={r.id} r={r} attachments={attachmentsFor(r)} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
