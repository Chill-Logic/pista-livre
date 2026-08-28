import * as React from "react";
import { Input } from "@/components/atoms/input";
import { FormField } from "./form-field";

/** FormField wrapping a text/number Input. */
export const InputField = React.forwardRef<
  HTMLInputElement,
  React.ComponentProps<"input"> & { label: string; error?: string }
>(({ label, error, id, name, ...props }, ref) => {
  const fieldId = id ?? name;
  return (
    <FormField label={label} htmlFor={fieldId} error={error}>
      <Input id={fieldId} name={name} ref={ref} {...props} />
    </FormField>
  );
});
InputField.displayName = "InputField";
