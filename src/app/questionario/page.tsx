import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { QuestionnaireStartForm } from "@/components/organisms/questionnaire-start-form";
import { container } from "@/infra/container";
import { startQuestionnaireAction } from "./actions";

export const metadata = {
  title: "Alugue com a gente — Pista Livre",
  description:
    "Responda algumas perguntas rápidas e veja o plano que faz sentido pra você.",
};

// Estoque e nome da empresa são lidos a cada acesso (senão o Next congela a
// página no build).
export const dynamic = "force-dynamic";

/** Entrada pública do questionário (link de campanha ou divulgação direta). */
export default async function QuestionnaireEntryPage() {
  let companyName = "Pista Livre";
  const models: { id: string; label: string }[] = [];
  try {
    const [company, vehicles] = await Promise.all([
      container.company.getCurrent(),
      container.vehicles.listAll(),
    ]);
    companyName = company.tradeName || companyName;
    const seen = new Set<string>();
    for (const v of vehicles) {
      if (seen.has(v.model.id)) continue;
      seen.add(v.model.id);
      models.push({ id: v.model.id, label: `${v.brand.name} ${v.model.name}` });
    }
    models.sort((a, b) => a.label.localeCompare(b.label));
  } catch {
    // best-effort: o form funciona sem a lista de veículos
  }

  return (
    <>
      <div className="text-center">
        <h1 className="text-2xl font-bold text-primary">{companyName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Antes de apresentar os planos, a gente faz algumas perguntas rápidas
          pra entender seu perfil. Leva 2 minutos.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Vamos começar</CardTitle>
        </CardHeader>
        <CardContent>
          <QuestionnaireStartForm
            action={startQuestionnaireAction}
            models={models}
          />
        </CardContent>
      </Card>
    </>
  );
}
