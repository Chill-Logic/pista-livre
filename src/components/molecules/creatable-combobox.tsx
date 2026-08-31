"use client";

import { useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/atoms/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/atoms/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/atoms/popover";
import { FormField } from "./form-field";

/**
 * A creatable combobox: pick an existing option or type a new one and "Criar".
 * Submits the chosen text through a hidden input named `name`, so it works in a
 * plain form. Deduplication happens server-side (find-or-create).
 */
export function CreatableCombobox({
  label,
  name,
  options,
  value,
  onChange,
  placeholder = "Selecione",
  searchPlaceholder = "Buscar ou criar…",
  createLabel = "Criar",
  numeric = false,
  error,
}: {
  label: string;
  name: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  /** Rótulo da ação de adicionar um valor novo (ex.: "Criar", "Sugerir"). */
  createLabel?: string;
  numeric?: boolean;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const q = query.trim();
  const filtered = options.filter((o) =>
    o.toLowerCase().includes(q.toLowerCase()),
  );
  const hasExact = options.some((o) => o.toLowerCase() === q.toLowerCase());
  const showCreate = q.length > 0 && !hasExact;

  function select(v: string) {
    onChange(v);
    setQuery("");
    setOpen(false);
  }

  return (
    <FormField label={label} error={error}>
      <input type="hidden" name={name} value={value} />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full justify-between font-normal"
          >
            <span className={value ? "" : "text-muted-foreground"}>
              {value || placeholder}
            </span>
            <ChevronsUpDown className="h-4 w-4 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0">
          <Command shouldFilter={false}>
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder={searchPlaceholder}
              inputMode={numeric ? "numeric" : undefined}
            />
            <CommandList>
              {filtered.length === 0 && !showCreate ? (
                <CommandEmpty>Nada encontrado.</CommandEmpty>
              ) : null}
              <CommandGroup>
                {filtered.map((o) => (
                  <CommandItem key={o} value={o} onSelect={() => select(o)}>
                    <Check
                      className={cn(
                        "h-4 w-4",
                        value === o ? "opacity-100" : "opacity-0",
                      )}
                    />
                    {o}
                  </CommandItem>
                ))}
                {showCreate ? (
                  <CommandItem
                    value={`__create__${q}`}
                    onSelect={() => select(q)}
                    className="text-primary"
                  >
                    <Plus className="h-4 w-4" />
                    {createLabel} “{q}”
                  </CommandItem>
                ) : null}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </FormField>
  );
}
