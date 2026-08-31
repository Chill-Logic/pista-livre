"use client";

import { useActionState, useEffect, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { CreatableCombobox } from "@/components/molecules/creatable-combobox";
import { maskPhone } from "@/lib/masks";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

interface Touch {
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string;
  utmContent: string;
  referrer: string;
  landing: string;
  touchAt: string;
}

const EMPTY: Touch = {
  utmSource: "",
  utmMedium: "",
  utmCampaign: "",
  utmTerm: "",
  utmContent: "",
  referrer: "",
  landing: "",
  touchAt: "",
};

const FT_COOKIE = "pl_ft";

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/** Public lead form. Captures last-touch from the URL and first-touch from a
 * durable cookie (set on the very first visit). */
export function LeadCaptureForm({
  action,
  models,
}: {
  action: Action;
  models: { id: string; label: string }[];
}) {
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [first, setFirst] = useState<Touch>(EMPTY);
  const [last, setLast] = useState<Touch>(EMPTY);
  const [ref, setRef] = useState("");
  const [phone, setPhone] = useState("");
  const [vehicle, setVehicle] = useState("");

  useEffect(() => {
    const url = new URL(window.location.href);
    const q = (k: string) => url.searchParams.get(k) ?? "";
    const current: Touch = {
      utmSource: q("utm_source"),
      utmMedium: q("utm_medium"),
      utmCampaign: q("utm_campaign"),
      utmTerm: q("utm_term"),
      utmContent: q("utm_content"),
      referrer: document.referrer || "",
      landing: url.pathname + url.search,
      touchAt: new Date().toISOString(),
    };
    setLast(current);
    setRef(q("ref"));

    const stored = readCookie(FT_COOKIE);
    if (stored) {
      try {
        setFirst({ ...EMPTY, ...(JSON.parse(stored) as Partial<Touch>) });
      } catch {
        setFirst(current);
      }
    } else {
      setFirst(current);
      const oneYear = 60 * 60 * 24 * 365;
      document.cookie = `${FT_COOKIE}=${encodeURIComponent(
        JSON.stringify(current),
      )}; path=/; max-age=${oneYear}; SameSite=Lax`;
    }
  }, []);

  if (state.ok) {
    return (
      <div className="rounded-lg border bg-success/10 p-6 text-center">
        <p className="text-lg font-semibold">Recebemos seu interesse! 🏍️</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Em breve nossa equipe entra em contato com você.
        </p>
      </div>
    );
  }

  const hidden = (prefix: "first" | "last", t: Touch) =>
    (
      [
        ["UtmSource", t.utmSource],
        ["UtmMedium", t.utmMedium],
        ["UtmCampaign", t.utmCampaign],
        ["UtmTerm", t.utmTerm],
        ["UtmContent", t.utmContent],
        ["Referrer", t.referrer],
        ["Landing", t.landing],
        ["TouchAt", t.touchAt],
      ] as const
    ).map(([k, v]) => (
      <input key={prefix + k} type="hidden" name={`${prefix}${k}`} value={v} />
    ));

  // Se o veículo escolhido bate com um do estoque → manda o id; senão é sugestão.
  const matched = models.find((m) => m.label === vehicle);

  return (
    <ActionForm action={dispatch} className="space-y-4">
      {/* honeypot (escondido de humanos) */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        className="hidden"
        aria-hidden="true"
      />
      {hidden("first", first)}
      {hidden("last", last)}
      <input type="hidden" name="ref" value={ref} />
      <input type="hidden" name="desiredModelId" value={matched?.id ?? ""} />
      <input
        type="hidden"
        name="desiredVehicle"
        value={matched ? "" : vehicle}
      />

      <InputField label="Seu nome" name="name" required placeholder="Nome completo" />
      <InputField
        label="WhatsApp / telefone"
        name="phone"
        required
        inputMode="tel"
        value={phone}
        onChange={(e) => setPhone(maskPhone(e.target.value))}
        placeholder="(21) 99999-9999"
      />
      <InputField label="E-mail (opcional)" name="email" type="email" />

      <CreatableCombobox
        label="Qual veículo você quer alugar?"
        name="vehicleChoice"
        options={models.map((m) => m.label)}
        value={vehicle}
        onChange={setVehicle}
        placeholder="Escolha ou sugira um veículo"
        searchPlaceholder="Buscar ou sugerir…"
        createLabel="Sugerir"
      />

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Enviando…" : "Quero alugar"}
      </Button>
    </ActionForm>
  );
}
