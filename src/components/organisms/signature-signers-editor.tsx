"use client";

import { useActionState, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Card } from "@/components/atoms/card";
import { Input } from "@/components/atoms/input";
import { Label } from "@/components/atoms/label";
import { ActionForm } from "@/components/molecules/action-form";
import { setSignersAction } from "@/app/gestao/assinaturas/actions";
import type { ActionState } from "@/lib/action-result";
import {
  SIGNER_CHANNELS,
  SIGNER_ROLES,
  type SignatureRequestSigner,
  type SignerChannel,
  type SignerRole,
} from "@/core/signatures/signature-request.entity";
import { signerChannelLabel, signerRoleLabel } from "@/lib/labels";

/** Alguém já cadastrado que pode virar signatário sem redigitação. */
export interface SignerCandidate {
  id: string;
  kind: "customer" | "user";
  label: string;
  name: string;
  email: string;
  documentation: string | null;
  phone: string | null;
}

interface Row {
  key: string;
  name: string;
  email: string;
  phone: string;
  documentation: string;
  order: number;
  role: SignerRole;
  notify: SignerChannel;
  auth: SignerChannel;
  customerId: string;
  userId: string;
}

function toRow(signer: SignatureRequestSigner): Row {
  return {
    key: signer.id,
    name: signer.name,
    email: signer.email,
    phone: signer.phone ?? "",
    documentation: signer.documentation ?? "",
    order: signer.order,
    role: signer.role,
    notify: signer.notify,
    auth: signer.auth,
    customerId: signer.customerId ?? "",
    userId: signer.userId ?? "",
  };
}

let seq = 0;
function blankRow(order: number): Row {
  seq += 1;
  return {
    key: `new-${seq}`,
    name: "",
    email: "",
    phone: "",
    documentation: "",
    order,
    role: "SIGN",
    notify: "EMAIL",
    auth: "EMAIL",
    customerId: "",
    userId: "",
  };
}

/**
 * Editor da lista de signatários. A ORDEM é a de assinatura: 1 é convidado
 * primeiro e só depois que ele assina o próximo é chamado; números iguais
 * assinam em paralelo. Por isso mover linha muda o número — o operador pensa
 * em "quem vem antes", não em preencher um campo.
 */
export function SignatureSignersEditor({
  requestId,
  signers,
  candidates,
  readOnly,
}: {
  requestId: string;
  signers: SignatureRequestSigner[];
  candidates: SignerCandidate[];
  readOnly: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(() => signers.map(toRow));
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    setSignersAction,
    {},
  );

  const update = (key: string, patch: Partial<Row>) =>
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );

  const move = (index: number, delta: number) =>
    setRows((current) => {
      const next = [...current];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      // Renumera pela posição — mover é a forma natural de definir a ordem.
      return next.map((row, i) => ({ ...row, order: i + 1 }));
    });

  const addFromCandidate = (candidateId: string) => {
    const candidate = candidates.find((c) => c.id === candidateId);
    const row = blankRow(rows.length + 1);
    if (!candidate) {
      setRows((current) => [...current, row]);
      return;
    }
    setRows((current) => [
      ...current,
      {
        ...row,
        name: candidate.name,
        email: candidate.email,
        phone: candidate.phone ?? "",
        documentation: candidate.documentation ?? "",
        customerId: candidate.kind === "customer" ? candidate.id : "",
        userId: candidate.kind === "user" ? candidate.id : "",
      },
    ]);
  };

  if (readOnly) {
    return (
      <div className="space-y-2">
        {signers.map((signer) => (
          <Card key={signer.id} className="p-3 text-sm">
            <p className="font-medium">
              {signer.order}. {signer.name}
            </p>
            <p className="text-xs text-muted-foreground">
              {signer.email} · {signerRoleLabel(signer.role)} · convite por{" "}
              {signerChannelLabel(signer.notify)}
            </p>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <ActionForm action={formAction} className="space-y-3">
      <input type="hidden" name="id" value={requestId} />

      {rows.map((row, index) => (
        <Card key={row.key} className="space-y-3 p-4">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-secondary px-2 py-1 text-xs font-semibold">
              {index + 1}º a assinar
            </span>
            <div className="ml-auto flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Mover para cima"
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Mover para baixo"
                disabled={index === rows.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Remover signatário"
                onClick={() =>
                  setRows((current) =>
                    current
                      .filter((r) => r.key !== row.key)
                      .map((r, i) => ({ ...r, order: i + 1 })),
                  )
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <input type="hidden" name="signerOrder" value={index + 1} />
          <input type="hidden" name="signerCustomerId" value={row.customerId} />
          <input type="hidden" name="signerUserId" value={row.userId} />

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={`name-${row.key}`}>Nome completo</Label>
              <Input
                id={`name-${row.key}`}
                name="signerName"
                value={row.name}
                onChange={(e) => update(row.key, { name: e.target.value })}
                placeholder="Nome e sobrenome"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`email-${row.key}`}>E-mail</Label>
              <Input
                id={`email-${row.key}`}
                name="signerEmail"
                type="email"
                value={row.email}
                onChange={(e) => update(row.key, { email: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`doc-${row.key}`}>CPF</Label>
              <Input
                id={`doc-${row.key}`}
                name="signerDocument"
                value={row.documentation}
                onChange={(e) =>
                  update(row.key, { documentation: e.target.value })
                }
                placeholder="000.000.000-00"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`phone-${row.key}`}>
                Telefone{" "}
                {row.notify === "WHATSAPP" || row.notify === "SMS" ? (
                  <span className="text-destructive">*</span>
                ) : null}
              </Label>
              <Input
                id={`phone-${row.key}`}
                name="signerPhone"
                value={row.phone}
                onChange={(e) => update(row.key, { phone: e.target.value })}
                placeholder="(00) 00000-0000"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor={`role-${row.key}`}>Papel</Label>
              <select
                id={`role-${row.key}`}
                name="signerRole"
                value={row.role}
                onChange={(e) =>
                  update(row.key, { role: e.target.value as SignerRole })
                }
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              >
                {SIGNER_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {signerRoleLabel(role)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`notify-${row.key}`}>Convite por</Label>
              <select
                id={`notify-${row.key}`}
                name="signerNotify"
                value={row.notify}
                onChange={(e) =>
                  update(row.key, { notify: e.target.value as SignerChannel })
                }
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              >
                {SIGNER_CHANNELS.map((channel) => (
                  <option key={channel} value={channel}>
                    {signerChannelLabel(channel)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`auth-${row.key}`}>Autenticar por</Label>
              <select
                id={`auth-${row.key}`}
                name="signerAuth"
                value={row.auth}
                onChange={(e) =>
                  update(row.key, { auth: e.target.value as SignerChannel })
                }
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              >
                {SIGNER_CHANNELS.filter((c) => c !== "NONE").map((channel) => (
                  <option key={channel} value={channel}>
                    {signerChannelLabel(channel)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </Card>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Adicionar signatário cadastrado"
          value=""
          onChange={(e) => {
            if (e.target.value) addFromCandidate(e.target.value);
            e.target.value = "";
          }}
          className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
        >
          <option value="">Adicionar cadastrado…</option>
          {candidates.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.label}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="outline"
          onClick={() => setRows((current) => [...current, blankRow(current.length + 1)])}
        >
          <Plus className="mr-1 h-4 w-4" /> Signatário avulso
        </Button>
        <Button type="submit" disabled={pending} className="ml-auto">
          {pending ? "Salvando…" : "Salvar signatários"}
        </Button>
      </div>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
    </ActionForm>
  );
}
