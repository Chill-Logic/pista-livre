import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import { QuestionnaireProgress } from "@/components/molecules/questionnaire-progress";
import { QuestionnaireQualificationForm } from "@/components/organisms/questionnaire-qualification-form";
import {
  QuestionnairePlanPicker,
  type PlanCard,
} from "@/components/organisms/questionnaire-plan-picker";
import { QuestionnaireRegistrationForm } from "@/components/organisms/questionnaire-registration-form";
import { container } from "@/infra/container";
import { isDomainError } from "@/core/shared/errors";
import { pickLatestMileage } from "@/lib/maintenance-view";
import { planPriceLabel, planTermsLabel } from "@/lib/plan-view";
import { buildHandoffLink } from "@/lib/questionnaire-handoff";
import { Button } from "@/components/atoms/button";
import { publicContact, type QuestionnaireSession } from "@/core/questionnaire/questionnaire.entity";
import {
  choosePlanAction,
  saveQualificationAction,
  submitRegistrationAction,
} from "../actions";

export const dynamic = "force-dynamic";

export const metadata = { title: "Seu atendimento — Pista Livre" };

/** Uma unidade disponível, do jeito que o cliente lê ("com 11.000 km"). */
interface FleetItem {
  label: string;
  mileage: number | null;
}

/**
 * Frota disponível hoje, com a quilometragem REAL (última leitura entre
 * vistoria e manutenção — o mesmo critério da ficha do veículo).
 */
async function availableFleet(): Promise<FleetItem[]> {
  try {
    const vehicles = (await container.vehicles.listAll())
      .filter((v) => v.status === "AVAILABLE")
      .slice(0, 6);
    return Promise.all(
      vehicles.map(async (v) => {
        const [insp, maint] = await Promise.all([
          container.inspections.latestMileageReading(v.id),
          container.maintenances.latestMileageReading(v.id),
        ]);
        return {
          label: `${v.brand.name} ${v.model.name} ${v.year}`,
          mileage: pickLatestMileage(insp, maint),
        };
      }),
    );
  } catch {
    return [];
  }
}

export default async function QuestionnairePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  let session: QuestionnaireSession;
  try {
    session = await container.questionnaire.getSession(token);
  } catch (error) {
    if (isDomainError(error)) return <ExpiredLink message={error.message} />;
    throw error;
  }

  const lead = session.leadId
    ? await container.crm.getLead(session.leadId).catch(() => null)
    : null;
  const contact = publicContact(session, lead);
  const firstName = contact.name.split(" ")[0] || "Olá";

  if (session.step === "QUALIFICATION") {
    return (
      <>
        <Header
          greeting={`${firstName}, antes de te apresentar os planos…`}
          subtitle="…queremos entender melhor seu perfil e o que você procura. São 4 perguntas."
          step={1}
        />
        <Card>
          <CardContent className="pt-6">
            <QuestionnaireQualificationForm
              action={saveQualificationAction}
              token={token}
            />
          </CardContent>
        </Card>
      </>
    );
  }

  if (session.step === "PLANS") {
    const [plans, fleet] = await Promise.all([
      container.questionnaire.listPlans(),
      availableFleet(),
    ]);
    const cards: PlanCard[] = plans.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      price: planPriceLabel(p),
      terms: planTermsLabel(p),
      highlights: p.highlights,
      ownershipAtEnd: p.ownershipAtEnd,
    }));

    return (
      <>
        <Header
          greeting={`${firstName}, olha o que a gente tem pra você`}
          subtitle="Escolha o plano que faz mais sentido — dá pra mudar depois, é só falar com a gente."
          step={2}
        />
        <QuestionnairePlanPicker
          action={choosePlanAction}
          token={token}
          plans={cards}
        />
        {fleet.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Disponíveis agora</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {fleet.map((f, i) => (
                <div
                  key={`${f.label}-${i}`}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <span>{f.label}</span>
                  <span className="text-muted-foreground">
                    {f.mileage != null
                      ? `${f.mileage.toLocaleString("pt-BR")} km`
                      : "km sob consulta"}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}
      </>
    );
  }

  if (session.step === "REGISTRATION") {
    const plan = await container.plans.findById(session.planId);
    return (
      <>
        <Header
          greeting={`${firstName}, falta só o cadastro`}
          subtitle="Precisamos destes dados para elaborar o contrato de locação."
          step={3}
        />
        {plan ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border bg-card p-4">
            <div>
              <p className="text-xs text-muted-foreground">Plano escolhido</p>
              <p className="font-medium">{plan.name}</p>
            </div>
            <Badge variant="neutral">{planPriceLabel(plan)}</Badge>
          </div>
        ) : null}
        <Card>
          <CardContent className="pt-6">
            <QuestionnaireRegistrationForm
              action={submitRegistrationAction}
              token={token}
              defaults={{
                name: contact.name,
                email: contact.email ?? "",
                phone: contact.phone,
              }}
            />
          </CardContent>
        </Card>
      </>
    );
  }

  const plan = await container.plans.findById(session.planId);
  const handoff = await container.questionnaire
    .handoff(token)
    .then(buildHandoffLink)
    .catch(() => null);

  return (
    <>
      <Header
        greeting={`Prontinho, ${firstName}! 🏍️`}
        subtitle={
          handoff?.url
            ? "Recebemos seus dados. Toque em Finalizar pra mandar o resumo pra gente no WhatsApp — a mensagem já vai escrita."
            : "Recebemos seus dados. Nossa equipe vai conferir tudo e falar com você pelo WhatsApp para finalizar o contrato."
        }
        step={4}
      />
      {handoff?.url ? (
        <Button asChild className="w-full">
          <a href={handoff.url} target="_blank" rel="noopener noreferrer">
            Finalizar
          </a>
        </Button>
      ) : null}
      {plan ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Seu plano</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-medium">{plan.name}</p>
            <p className="text-sm text-muted-foreground">
              {planPriceLabel(plan)} · {planTermsLabel(plan)}
            </p>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

function Header({
  greeting,
  subtitle,
  step,
}: {
  greeting: string;
  subtitle: string;
  step: 1 | 2 | 3 | 4;
}) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">{greeting}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
      </div>
      <QuestionnaireProgress current={step} />
    </div>
  );
}

function ExpiredLink({ message }: { message: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Link indisponível</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">{message}</p>
      </CardContent>
    </Card>
  );
}
