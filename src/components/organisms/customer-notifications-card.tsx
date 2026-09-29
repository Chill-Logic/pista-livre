"use client";

import { useActionState, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { Input } from "@/components/atoms/input";
import { ActionForm } from "@/components/molecules/action-form";
import { asaasNotificationEventLabel } from "@/lib/labels";
import type { AsaasNotification } from "@/core/ports/payment-read.port";
import type { ActionState } from "@/lib/action-result";
import { updateCustomerNotificationsAction } from "@/app/gestao/clientes/actions";

/** Canais que o Asaas dispara PARA O CLIENTE. */
const CHANNELS = [
  { key: "emailEnabledForCustomer", label: "E-mail" },
  { key: "smsEnabledForCustomer", label: "SMS" },
  { key: "whatsappEnabledForCustomer", label: "WhatsApp" },
  { key: "phoneCallEnabledForCustomer", label: "Voz" },
] as const;

type ChannelKey = (typeof CHANNELS)[number]["key"];

/**
 * O Asaas tem MAIS DE UMA linha por evento, com agendamentos diferentes (ex.:
 * "vencida" no dia e de novo 3 dias depois). Sem mostrar o prazo, a lista
 * apareceria com dois itens de nome idêntico e nenhum jeito de saber qual é
 * qual — então o prazo é parte da identidade da linha aqui.
 */
const SCHEDULED_EVENTS: Record<string, string> = {
  PAYMENT_DUEDATE_WARNING: "dias antes",
  PAYMENT_OVERDUE: "dias depois",
};

/**
 * Notificações que o Asaas envia ao cliente, por evento. READ-THROUGH: a
 * configuração mora lá, aqui só lemos e regravamos — nada é espelhado.
 *
 * Marcar um checkbox NÃO salva: o estado é local até o "Salvar". Um clique
 * errado numa tela de cobrança não pode virar mudança no provedor sem querer.
 */
export function CustomerNotificationsCard({
  customerId,
  notifications,
  linked,
  contactEmail,
}: {
  customerId: string;
  notifications: AsaasNotification[];
  linked: boolean;
  /** E-mail do contato de emergência — o ÚNICO canal que o Asaas duplica. */
  contactEmail?: string | null;
}) {
  const [rows, setRows] = useState(notifications);
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    updateCustomerNotificationsAction,
    {},
  );

  // Depois de salvar, o servidor revalida e manda a configuração nova: adota
  // ela como o novo "limpo" (senão o botão ficaria sujo para sempre).
  const incoming = JSON.stringify(notifications);
  useEffect(() => {
    setRows(notifications);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  const dirty = JSON.stringify(rows) !== incoming;

  const patch = (id: string, changes: Partial<AsaasNotification>) =>
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...changes } : r)),
    );

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-1 space-y-0">
        <CardTitle>Notificações do Asaas</CardTitle>
        <p className="text-xs text-muted-foreground">
          O que o Asaas avisa a este cliente, e por onde. A configuração fica no
          Asaas; aqui você lê e altera.
        </p>
        {/* Marcar WhatsApp aqui achando que o contato de emergência recebe é o
            erro fácil de cometer: o Asaas só duplica e-mail. */}
        <p className="text-xs text-muted-foreground">
          <strong className="font-medium">SMS, WhatsApp e voz</strong> vão
          sempre para o telefone do próprio cliente — o Asaas não aceita um
          segundo número.{" "}
          {contactEmail ? (
            <>
              Só o e-mail tem cópia, e ela vai para{" "}
              <strong className="font-medium">{contactEmail}</strong> (contato
              de emergência).
            </>
          ) : (
            <>
              Só o e-mail tem cópia — preencha o e-mail do contato de emergência
              no cadastro para que ele receba.
            </>
          )}
        </p>
      </CardHeader>
      <CardContent>
        {!linked ? (
          <p className="text-sm text-muted-foreground">
            Cliente ainda não vinculado ao Asaas.
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Não foi possível carregar as notificações agora.
          </p>
        ) : (
          <ActionForm action={dispatch} className="space-y-4">
            <input type="hidden" name="customerId" value={customerId} />
            <input type="hidden" name="payload" value={JSON.stringify(rows)} />

            <ul className="divide-y divide-border rounded-lg border">
              {rows.map((row) => (
                <li key={row.id} className="space-y-3 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <Checkbox
                        checked={row.enabled}
                        onChange={() =>
                          patch(row.id, { enabled: !row.enabled })
                        }
                      />
                      {asaasNotificationEventLabel(row.event)}
                      {SCHEDULED_EVENTS[row.event] ? (
                        <span className="font-normal text-muted-foreground">
                          {row.scheduleOffset === 0
                            ? "· no dia"
                            : `· ${row.scheduleOffset} ${SCHEDULED_EVENTS[row.event]}`}
                        </span>
                      ) : null}
                    </label>
                    {SCHEDULED_EVENTS[row.event] ? (
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Input
                          type="number"
                          min={0}
                          max={30}
                          value={String(row.scheduleOffset)}
                          onChange={(e) =>
                            patch(row.id, {
                              scheduleOffset: Math.max(
                                0,
                                Number(e.target.value) || 0,
                              ),
                            })
                          }
                          className="h-8 w-20"
                        />
                        {SCHEDULED_EVENTS[row.event]}
                      </label>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-4 pl-6">
                    {CHANNELS.map((ch) => (
                      <label
                        key={ch.key}
                        className="flex items-center gap-2 text-sm text-muted-foreground"
                      >
                        <Checkbox
                          checked={row[ch.key as ChannelKey]}
                          disabled={!row.enabled}
                          onChange={() =>
                            patch(row.id, {
                              [ch.key]: !row[ch.key as ChannelKey],
                            } as Partial<AsaasNotification>)
                          }
                        />
                        {ch.label}
                      </label>
                    ))}
                  </div>
                </li>
              ))}
            </ul>

            {state.error ? (
              <p className="text-sm text-destructive">{state.error}</p>
            ) : null}
            <div className="flex flex-wrap items-center justify-end gap-3">
              {dirty ? (
                <span className="text-xs text-muted-foreground">
                  Alterações não salvas.
                </span>
              ) : state.ok ? (
                <span className="text-xs text-success">Salvo no Asaas.</span>
              ) : null}
              <Button type="submit" disabled={pending || !dirty}>
                {pending ? "Salvando…" : "Salvar"}
              </Button>
            </div>
          </ActionForm>
        )}
      </CardContent>
    </Card>
  );
}
