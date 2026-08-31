"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { Checkbox } from "@/components/atoms/checkbox";
import { CHANNEL_PRESETS, channelPreset } from "@/core/crm/channel-presets";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * Cria um link rastreável. Escolher o canal ("onde vou publicar") pré-preenche
 * origem/mídia (utm source/medium); o staff só nomeia a campanha. Editável p/
 * "Outro".
 */
export function CampaignLinkForm({ action }: { action: Action }) {
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [channel, setChannel] = useState("instagram_bio");
  const [source, setSource] = useState(channelPreset("instagram_bio")!.utmSource);
  const [medium, setMedium] = useState(channelPreset("instagram_bio")!.utmMedium);

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  return (
    <ActionForm action={dispatch} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField
          label="Nome do link (interno)"
          name="label"
          required
          placeholder="Ex.: Instagram bio — motos julho"
        />
        <SelectField
          label="Onde vai publicar? (canal)"
          name="channel"
          value={channel}
          onValueChange={(v) => {
            setChannel(v);
            const p = channelPreset(v);
            setSource(p?.utmSource ?? "");
            setMedium(p?.utmMedium ?? "");
          }}
          options={CHANNEL_PRESETS.map((c) => ({ value: c.key, label: c.label }))}
        />
        <InputField
          label="Campanha (utm_campaign)"
          name="utmCampaign"
          required
          placeholder="Ex.: motos-julho"
        />
        <InputField
          label="Origem (utm_source)"
          name="utmSource"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder="instagram, google…"
        />
        <InputField
          label="Mídia (utm_medium)"
          name="utmMedium"
          value={medium}
          onChange={(e) => setMedium(e.target.value)}
          placeholder="social, cpc, flyer…"
        />
        <InputField
          label="Conteúdo (utm_content) — opcional"
          name="utmContent"
          placeholder="Ex.: story-1, criativo-A"
        />
      </div>

      <label className="flex items-center gap-2 text-sm">
        <Checkbox name="isTest" />
        Link de teste (sandbox) — os leads que entrarem por ele ficam fora das
        métricas
      </label>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Gerando…" : "Gerar link"}
        </Button>
      </div>
    </ActionForm>
  );
}
