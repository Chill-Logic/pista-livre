"use client";

import { useEffect, useState } from "react";

export interface Touch {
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

/**
 * Atribuição de campanha do lado do cliente: last-touch sai da URL atual e
 * first-touch de um cookie durável gravado no PRIMEIRO acesso (por isso mora no
 * browser, não no servidor). Compartilhado pela landing e pelo questionário.
 */
export function useAttribution(): { first: Touch; last: Touch; ref: string } {
  const [first, setFirst] = useState<Touch>(EMPTY);
  const [last, setLast] = useState<Touch>(EMPTY);
  const [ref, setRef] = useState("");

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
      return;
    }
    setFirst(current);
    const oneYear = 60 * 60 * 24 * 365;
    document.cookie = `${FT_COOKIE}=${encodeURIComponent(
      JSON.stringify(current),
    )}; path=/; max-age=${oneYear}; SameSite=Lax`;
  }, []);

  return { first, last, ref };
}

/** Campos escondidos com a atribuição, no formato que as actions leem. */
export function AttributionFields({
  first,
  last,
  refCode,
}: {
  first: Touch;
  last: Touch;
  refCode: string;
}) {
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

  return (
    <>
      {hidden("first", first)}
      {hidden("last", last)}
      <input type="hidden" name="ref" value={refCode} />
    </>
  );
}

/** Honeypot: bots preenchem, humanos não veem. */
export function HoneypotField() {
  return (
    <input
      type="text"
      name="website"
      tabIndex={-1}
      autoComplete="off"
      className="hidden"
      aria-hidden="true"
    />
  );
}
