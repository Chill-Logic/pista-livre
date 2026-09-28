import { cn } from "@/lib/utils";

const STEP_LABELS = ["Seu perfil", "Planos", "Cadastro"] as const;

/** Trilho de 3 etapas do questionário público (1-indexado). */
export function QuestionnaireProgress({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="flex items-center gap-2" aria-label="Etapas">
      {STEP_LABELS.map((label, i) => {
        const step = i + 1;
        const done = current > step;
        const active = current === step;
        return (
          <li key={label} className="flex flex-1 flex-col gap-1">
            <span
              className={cn(
                "h-1.5 rounded-full",
                done || active ? "bg-primary" : "bg-muted",
              )}
              aria-hidden="true"
            />
            <span
              className={cn(
                "text-xs",
                active
                  ? "font-medium text-foreground"
                  : "text-muted-foreground",
              )}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
