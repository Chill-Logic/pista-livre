"use client";

import { startTransition, type ComponentProps } from "react";

/**
 * A form bound to a Server Action WITHOUT React 19's automatic form reset.
 *
 * `<form action={formAction}>` resets uncontrolled fields after every
 * submission — including on validation errors, which wipes what the user typed.
 * We instead submit via `onSubmit` and dispatch the action inside a transition,
 * so the DOM values are preserved and only the error message changes.
 *
 * `action` is the dispatch returned by `useActionState` (i.e. `formAction`).
 */
export function ActionForm({
  action,
  onSubmit,
  children,
  ...rest
}: Omit<ComponentProps<"form">, "action"> & {
  action: (formData: FormData) => void;
}) {
  return (
    <form
      {...rest}
      onSubmit={(e) => {
        onSubmit?.(e);
        if (e.defaultPrevented) return;
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => action(formData));
      }}
    >
      {children}
    </form>
  );
}
