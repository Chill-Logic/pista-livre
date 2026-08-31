"use client";

import { useState } from "react";
import { Input } from "@/components/atoms/input";
import { FormField } from "./form-field";
import { formatCurrency } from "@/lib/format";
import { onlyDigits } from "@/lib/masks";

function toCents(value: number | string | null | undefined): number {
  if (value == null || value === "") return 0;
  return Math.round(Number(value) * 100);
}

/**
 * Currency (BRL) input that formats while typing, cents-first: digitar "16250"
 * mostra "R$ 162,50". Envia o valor numérico ("162.50") num input escondido —
 * o input visível não tem `name`, então o servidor recebe já parseável.
 */
export function MoneyField({
  label,
  name,
  defaultValue,
  required,
  error,
  onValueChange,
}: {
  label: string;
  name: string;
  defaultValue?: number | string | null;
  required?: boolean;
  error?: string;
  /** Notifies the parent of the numeric value (reais) as the user types. */
  onValueChange?: (value: number) => void;
}) {
  const [cents, setCents] = useState(() => toCents(defaultValue));

  const display = cents > 0 ? formatCurrency(cents / 100) : "";
  const numeric = cents > 0 ? (cents / 100).toFixed(2) : "";

  return (
    <FormField label={label} error={error}>
      <input type="hidden" name={name} value={numeric} />
      <Input
        inputMode="numeric"
        placeholder="R$ 0,00"
        required={required}
        value={display}
        onChange={(e) => {
          const c = Number(onlyDigits(e.target.value) || "0");
          setCents(c);
          onValueChange?.(c / 100);
        }}
      />
    </FormField>
  );
}
