import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import { Button } from "@/components/atoms/button";
import { CampaignLinkForm } from "@/components/organisms/campaign-link-form";
import { CopyField } from "@/components/molecules/copy-field";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { container } from "@/infra/container";
import { env } from "@/infra/config/env";
import { channelLabel } from "@/core/crm/channel-presets";
import {
  createCampaignLinkAction,
  createTestLeadAction,
  deleteCampaignLinkAction,
} from "../actions";

export default async function CampaignLinksPage() {
  const links = await container.crm.listCampaignLinks();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/crm">← CRM</Link>
        </Button>
        <h1 className="text-2xl font-bold">Links de campanha</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        Gere um link por canal de divulgação. Ele carrega os UTMs pra atribuir de
        onde cada lead veio — crie uma vez e reuse.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Novo link</CardTitle>
        </CardHeader>
        <CardContent>
          <CampaignLinkForm action={createCampaignLinkAction} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Links criados ({links.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {links.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum link ainda. Crie o primeiro acima.
            </p>
          ) : (
            <ul className="space-y-4">
              {links.map((l) => (
                <li key={l.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {l.label}
                      {l.isTest ? <Badge variant="warning">Teste</Badge> : null}
                    </span>
                    <Badge variant="neutral">{channelLabel(l.channel)}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {l.utmSource} · {l.utmMedium} · {l.utmCampaign}
                    {l.utmContent ? ` · ${l.utmContent}` : ""}
                  </p>
                  <div className="mt-2">
                    <CopyField value={`${env.APP_URL}/l/${l.code}`} />
                  </div>
                  <div className="mt-2 flex items-center justify-end gap-2">
                    <ConfirmActionButton
                      action={createTestLeadAction}
                      hidden={{ campaignLinkId: l.id }}
                      title="Gerar lead de teste?"
                      description="Cria um lead de sandbox por este link (fora das métricas) pra você validar o funil."
                      triggerLabel="Simular lead"
                    />
                    <ConfirmActionButton
                      action={deleteCampaignLinkAction}
                      hidden={{ linkId: l.id }}
                      title="Apagar link de campanha?"
                      description="Remove o link. Os leads que vieram por ele continuam no funil (a atribuição por origem é preservada), só perdem o vínculo com este link."
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
