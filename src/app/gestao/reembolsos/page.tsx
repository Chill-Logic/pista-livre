import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { ReimbursementStatusBadge } from "@/components/molecules/reimbursement-status-badge";
import { ReimbursementsLiveRefresh } from "@/components/molecules/reimbursements-live-refresh";
import { ReimbursementReviewActions } from "@/components/organisms/reimbursement-review-actions";
import { container } from "@/infra/container";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { pixKeyTypeLabel } from "@/lib/labels";
import type { ReimbursementRequest } from "@/core/reimbursements/reimbursement.entity";

export const dynamic = "force-dynamic";

function RequestRow({
  r,
  review,
}: {
  r: ReimbursementRequest;
  review?: boolean;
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
          />
        ) : (
          <ReimbursementStatusBadge status={r.status} />
        )}
      </div>

      <p className="text-sm">{r.reason}</p>
      <p className="text-xs text-muted-foreground">
        Destino: {pixKeyTypeLabel(r.pixKeyType)} · {r.pixKey}
      </p>
      {r.staffNote ? (
        <p className="text-xs text-destructive">Recusado: {r.staffNote}</p>
      ) : null}
    </li>
  );
}

export default async function ReimbursementsPage() {
  const all = await container.reimbursements.listAll();
  const pending = all.filter((r) => r.status === "PENDING");
  const history = all.filter((r) => r.status !== "PENDING");

  return (
    <div className="space-y-6">
      <ReimbursementsLiveRefresh />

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
                <RequestRow key={r.id} r={r} review />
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
                <RequestRow key={r.id} r={r} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
