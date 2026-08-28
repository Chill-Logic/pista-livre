"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import { SelectField } from "./select-field";
import { attachDocumentAction } from "@/app/gestao/documents-actions";
import type { ActionState } from "@/lib/action-result";
import type { DocumentOwnerType } from "@/core/documents/document.entity";

/**
 * Polymorphic upload form. Either pins a category (`categoryId`) or shows a
 * category picker (`categories`). Reused for vehicle photos and documents, and
 * ready for customers/rentals.
 */
export function DocumentUploadForm({
  ownerType,
  ownerId,
  accept,
  buttonLabel = "Enviar",
  categoryId,
  categories,
}: {
  ownerType: DocumentOwnerType;
  ownerId: string;
  accept: string;
  buttonLabel?: string;
  categoryId?: string;
  categories?: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    attachDocumentAction,
    {},
  );
  const [selected, setSelected] = useState(categories?.[0]?.id ?? "");

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="ownerType" value={ownerType} />
      <input type="hidden" name="ownerId" value={ownerId} />
      {categoryId ? (
        <input type="hidden" name="categoryId" value={categoryId} />
      ) : null}
      {categories ? (
        <div className="w-44">
          <SelectField
            label="Tipo"
            name="categoryId"
            value={selected}
            onValueChange={setSelected}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
          />
        </div>
      ) : null}
      <Input
        type="file"
        name="file"
        accept={accept}
        required
        className="max-w-xs cursor-pointer pt-1.5"
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Enviando…" : buttonLabel}
      </Button>
      {state.error ? (
        <p className="w-full text-sm text-destructive">{state.error}</p>
      ) : null}
    </form>
  );
}
