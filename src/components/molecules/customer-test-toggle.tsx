"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Checkbox } from "@/components/atoms/checkbox";
import { toggleCustomerTestAction } from "@/app/gestao/clientes/actions";

/**
 * Marca o cliente como TESTE — escondido por padrão na lista de clientes
 * (filtro Reais/Todos/Teste). É visibilidade, não métrica. Submete na mudança.
 */
export function CustomerTestToggle({
  customerId,
  isTest,
}: {
  customerId: string;
  isTest: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const onChange = (checked: boolean) => {
    const fd = new FormData();
    fd.set("customerId", customerId);
    if (checked) fd.set("isTest", "1");
    startTransition(async () => {
      await toggleCustomerTestAction({}, fd);
      router.refresh();
    });
  };

  return (
    <label className="flex items-center gap-2 text-sm">
      <Checkbox
        defaultChecked={isTest}
        disabled={pending}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      Cliente de teste (esconder da lista)
    </label>
  );
}
