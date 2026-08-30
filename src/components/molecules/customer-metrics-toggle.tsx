"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Checkbox } from "@/components/atoms/checkbox";
import { toggleCustomerMetricsAction } from "@/app/gestao/clientes/actions";

/**
 * Toggle whether a customer's charges count in the delinquency metrics — handy
 * to drop test data that polluted the base. Submits on change.
 */
export function CustomerMetricsToggle({
  customerId,
  excluded,
}: {
  customerId: string;
  excluded: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const ref = useRef<HTMLInputElement>(null);

  const onChange = (checked: boolean) => {
    const fd = new FormData();
    fd.set("customerId", customerId);
    if (checked) fd.set("exclude", "1");
    startTransition(async () => {
      await toggleCustomerMetricsAction({}, fd);
      router.refresh();
    });
  };

  return (
    <label className="flex items-center gap-2 text-sm">
      <Checkbox
        ref={ref}
        defaultChecked={excluded}
        disabled={pending}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      Ignorar nas métricas de inadimplência
    </label>
  );
}
