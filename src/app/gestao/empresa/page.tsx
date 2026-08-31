import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { CompanyForm } from "@/components/organisms/company-form";
import { IntegrationsManager } from "@/components/organisms/integrations-manager";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { DocumentsList } from "@/components/organisms/documents-list";
import { container } from "@/infra/container";
import { env } from "@/infra/config/env";
import { FILE_ACCEPT } from "@/core/documents/document.entity";
import {
  updateCompanyAction,
  saveIntegrationAction,
  testIntegrationAction,
  registerInterWebhookAction,
  checkInterWebhookAction,
} from "./actions";

export default async function CompanyPage() {
  const company = await container.company.getCurrent();
  const [docs, docCategories, integrations] = await Promise.all([
    container.documents.listByOwner("COMPANY", company.id),
    container.documentCategories.listForOwner("COMPANY"),
    container.integrations.listForCurrentCompany(),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Empresa</h1>
        <p className="text-sm text-muted-foreground">
          Dados cadastrais da locadora e documentos da empresa.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Dados cadastrais</CardTitle>
        </CardHeader>
        <CardContent>
          <CompanyForm action={updateCompanyAction} company={company} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Integrações</CardTitle>
          <p className="text-xs text-muted-foreground">
            Chaves dos provedores (Asaas, Clicksign…) — guardadas cifradas no
            banco. Editar aqui vale sem novo deploy.
          </p>
        </CardHeader>
        <CardContent>
          <IntegrationsManager
            integrations={integrations}
            saveAction={saveIntegrationAction}
            testAction={testIntegrationAction}
            registerWebhookAction={registerInterWebhookAction}
            checkWebhookAction={checkInterWebhookAction}
            webhookUrl={`${env.APP_URL}/api/webhooks/inter`}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Documentos (contrato social, CNPJ…)</CardTitle>
          <DocumentUploadDialog
            ownerType="COMPANY"
            ownerId={company.id}
            categories={docCategories}
            accept={FILE_ACCEPT}
            buttonLabel="Anexar documentos"
          />
        </CardHeader>
        <CardContent>
          <DocumentsList
            documents={docs}
            ownerType="COMPANY"
            ownerId={company.id}
            categories={docCategories}
          />
        </CardContent>
      </Card>
    </div>
  );
}
