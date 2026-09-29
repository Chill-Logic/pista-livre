"use client";

import { useState } from "react";
import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { maskPhone } from "@/lib/masks";
import type { ActionState } from "@/lib/action-result";
import { convertProposalToLeadAction } from "@/app/gestao/crm/proposals-actions";

/**
 * "Criar lead a partir desta proposta": puxa uma proposta avulsa pro funil.
 *
 * O contato vem congelado da proposta, mas é EDITÁVEL: o telefone é opcional na
 * proposta e obrigatório no lead, então é aqui que ele se completa.
 */
export function ConvertProposalDialog({
  proposalId,
  name,
  phone,
  email,
}: {
  proposalId: string;
  name: string;
  phone: string | null;
  email: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [leadName, setLeadName] = useState(name);
  const [leadPhone, setLeadPhone] = useState(maskPhone(phone ?? ""));
  const [leadEmail, setLeadEmail] = useState(email ?? "");
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    convertProposalToLeadAction,
    {},
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Criar lead
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Criar lead a partir desta proposta</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Leva o contato desta proposta para o funil do CRM. A proposta passa a
          aparecer no lead, com o histórico.
        </p>
        <ActionForm action={dispatch} className="space-y-3">
          <input type="hidden" name="proposalId" value={proposalId} />
          <InputField
            label="Nome"
            name="name"
            value={leadName}
            onChange={(e) => setLeadName(e.target.value)}
            required
          />
          <InputField
            label="Telefone"
            name="phone"
            value={leadPhone}
            onChange={(e) => setLeadPhone(maskPhone(e.target.value))}
            placeholder="(00) 00000-0000"
            required
          />
          <InputField
            label="E-mail — opcional"
            name="email"
            type="email"
            value={leadEmail}
            onChange={(e) => setLeadEmail(e.target.value)}
          />
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Criando…" : "Criar lead"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
