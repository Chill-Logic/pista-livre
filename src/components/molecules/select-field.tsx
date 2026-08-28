"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import { FormField } from "./form-field";

export interface SelectOption {
  value: string;
  label: string;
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
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}
