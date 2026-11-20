import { env } from "@/infra/config/env";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, day } from "../shared";

const spa = () => env.SPA_GESTAO_URL.replace(/\/$/, "");

/** The page that opens one file (staff): "Ver" and "Baixar". */
export const documentLink = (id: string) => `${spa()}/gestao/documentos/${id}`;

/** The company (chat + MCP): registration, contact, address and its documents. */
export const COMPANY_TOOLS: AiTool[] = [
  {
    name: "ver_empresa",
    title: "Ver dados da empresa",
    description:
      "Dados da própria locadora: razão social, nome fantasia, CNPJ, representante legal, e-mail, telefone, WhatsApp, chave PIX e endereço, mais os documentos da empresa (contrato social, cartão CNPJ, alvarás…) com o link de cada um. Use para \"qual o e-mail/telefone/PIX da empresa?\" e \"onde acho o cartão CNPJ?\": passe o link do documento e diga que ele também está em Configurações › Empresa › Documentos.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run() {
      const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
      if (!company) return { encontrada: false };
      const docs = await prisma.document.findMany({
        where: { ownerType: "COMPANY", ownerId: company.id },
        include: { category: true },
        orderBy: { createdAt: "desc" },
      });
      const address = [
        [company.addressLine, company.addressNumber].filter(Boolean).join(", "),
        company.complement,
        company.neighborhood,
        [company.city, company.state].filter(Boolean).join(" - "),
        company.zip && `CEP ${company.zip}`,
      ]
        .filter(Boolean)
        .join(", ");
      return {
        razao_social: company.legalName,
        nome_fantasia: company.tradeName,
        cnpj: company.document,
        representante_legal: company.representative,
        email: company.email,
        telefone: company.phone,
        whatsapp: company.whatsapp,
        chave_pix: company.pixKey,
        endereco: address || null,
        tela: `${spa()}/gestao/empresa`,
        onde_fica: "Configurações › Empresa (dados no topo, documentos no fim da página)",
        documentos: docs.map((d) => ({
          id: d.id,
          arquivo: d.filename,
          tipo: d.category?.name ?? "Sem categoria",
          enviado_em: day(d.createdAt),
          link: documentLink(d.id),
        })),
      };
    },
  },
];
