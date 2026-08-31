import { LeadCaptureForm } from "@/components/organisms/lead-capture-form";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { container } from "@/infra/container";
import { createLeadPublicAction } from "./actions";

export const metadata = {
  title: "Quero alugar — Pista Livre",
  description: "Deixe seus dados e escolha o veículo que você quer alugar.",
};

// Página PÚBLICA (fora do gate do middleware) — captação de lead.
export default async function QueroAlugarPage() {
  let companyName = "Pista Livre";
  let models: { id: string; label: string }[] = [];
  try {
    const [company, list] = await Promise.all([
      container.company.getCurrent(),
      container.models.list(),
    ]);
    companyName = company.tradeName || companyName;
    models = list.map((m) => ({ id: m.id, label: `${m.brand.name} ${m.name}` }));
  } catch {
    // best-effort: form ainda funciona sem a lista de modelos
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-bold text-primary">{companyName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Alugue sua moto ou veículo com a gente. Deixe seu contato que a gente
          te chama!
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Quero alugar</CardTitle>
        </CardHeader>
        <CardContent>
          <LeadCaptureForm action={createLeadPublicAction} models={models} />
        </CardContent>
      </Card>
    </main>
  );
}
