"use client";

import { Input } from "@/components/atoms/input";
import { formatCurrency } from "@/lib/format";
import { onlyDigits } from "@/lib/masks";

/**
 * Controlled BRL money input (cents-first mask): digitar "20411" mostra
 * "R$ 204,11". `value`/`onChange` trabalham em reais (número). Para state local
 * — diferente do MoneyField, que serve a forms via input escondido.
 */
export function MoneyInput({
  value,
  onChange,
  className,
  placeholder = "R$ 0,00",
}: {
  value: number;
  onChange: (value: number) => void;
  className?: string;
  placeholder?: string;
}) {
  const display = value > 0 ? formatCurrency(value) : "";
  return (
    <Input
      inputMode="numeric"
      placeholder={placeholder}
      value={display}
      onChange={(e) => onChange(Number(onlyDigits(e.target.value) || "0") / 100)}
      className={className}
    />
  );
}
