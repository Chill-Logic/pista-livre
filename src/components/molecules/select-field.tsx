"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import { badgeVariants, type BadgeProps } from "@/components/atoms/badge";
import { cn } from "@/lib/utils";
import { FormField } from "./form-field";

export interface SelectOption {
  value: string;
  label: string;
  /** Selo curto à direita do rótulo (ex.: o status da locação). */
  badge?: { label: string; variant?: BadgeProps["variant"] };
}

/**
 * FormField wrapping a shadcn Select. Works both controlled (value +
 * onValueChange) and as a plain form control (name + defaultValue).
 */
export function SelectField({
  label,
  name,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  disabled,
  error,
}: {
  label: string;
  name?: string;
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: string;
}) {
  return (
    <FormField label={label} error={error}>
      <Select
        name={name}
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange}
        disabled={disabled}
      >
        <SelectTrigger>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              <span className="flex w-full items-center gap-2">
                <span className="truncate">{o.label}</span>
                {o.badge ? (
                  // <span>, não o <Badge> (div): isto também é renderizado
                  // DENTRO do botão do trigger, que só aceita conteúdo inline.
                  <span
                    className={cn(
                      badgeVariants({ variant: o.badge.variant ?? "neutral" }),
                      "shrink-0 px-2 py-0 text-[10px]",
                    )}
                  >
                    {o.badge.label}
                  </span>
                ) : null}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}
