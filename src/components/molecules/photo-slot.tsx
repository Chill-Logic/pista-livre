"use client";

import { useRef, useState } from "react";
import { Camera, ImagePlus, X } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { FormField } from "./form-field";
import { IMAGE_ACCEPT } from "@/core/documents/document.entity";

/**
 * One inspection photo slot with two ways to add the image: take a photo now
 * (camera) or pick from gallery/files. Both feed a single hidden file input
 * (via DataTransfer) that the form submits under `name`. Required photos are
 * validated on the server (see createInspectionAction).
 */
export function PhotoSlot({
  name,
  label,
  required,
}: {
  name: string;
  label: string;
  required?: boolean;
}) {
  const submitRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);

  function adopt(file: File | undefined) {
    if (!file) return;
    const dt = new DataTransfer();
    dt.items.add(file);
    if (submitRef.current) submitRef.current.files = dt.files;
    setPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  }

  function clear() {
    if (submitRef.current) submitRef.current.value = "";
    setPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }

  return (
    <FormField label={`${label}${required ? " *" : ""}`}>
      {/* the submitting input (kept out of the layout, no `required` so a hidden
          field never blocks submit — the server enforces required photos) */}
      <input ref={submitRef} type="file" name={name} accept={IMAGE_ACCEPT} hidden />
      <input
        ref={cameraRef}
        type="file"
        accept={IMAGE_ACCEPT}
        capture="environment"
        hidden
        onChange={(e) => adopt(e.target.files?.[0])}
      />
      <input
        ref={galleryRef}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(e) => adopt(e.target.files?.[0])}
      />

      {preview ? (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview}
            alt={label}
            className="aspect-video w-full rounded-md border object-cover"
          />
          <button
            type="button"
            onClick={clear}
            title="Remover"
            className="absolute right-1 top-1 rounded-md bg-card/80 p-1 text-muted-foreground backdrop-blur hover:text-destructive"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => cameraRef.current?.click()}
          >
            <Camera className="mr-1.5 h-4 w-4" /> Tirar foto
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => galleryRef.current?.click()}
          >
            <ImagePlus className="mr-1.5 h-4 w-4" /> Galeria
          </Button>
        </div>
      )}
    </FormField>
  );
}
