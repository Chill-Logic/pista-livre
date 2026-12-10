import { z } from "zod";
import { MAINTENANCE_SERVICES } from "@/core/maintenances/maintenance.entity";
import { MAINTENANCE_REQUEST_KIND_LABELS } from "@/core/maintenance-requests/maintenance-request.entity";
import { MAX_MILEAGE } from "@/core/maintenance-requests/maintenance-request.service";
import { ValidationError } from "@/core/shared/errors";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import {
  MAINTENANCE_REQUEST_ORIGIN_LABELS,
  MAINTENANCE_REQUEST_STATUS_LABELS,
  MAINTENANCE_SERVICE_LABELS,
} from "@/lib/labels";
import { linkRequestToMaintenance } from "@/lib/maintenance-requests/link";
import { type AiTool, LIST_LIMIT, VEHICLE_INCLUDE, day, parse, vehicleLabel } from "../shared";
import { checkFiles, fileList, fileUnder } from "./maintenance-write";

const gestao = (path: string) => `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/${path}`;
const CONFIRM_NOTE =
  "Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.";

/** Categories (slugs from seed-config, owner MAINTENANCE_REQUEST). */
const REQUEST_FILE_KINDS = ["painel-hodometro", "foto", "orcamento", "outro"] as const;

const STATUS_BY_WORD: Record<string, "OPEN" | "DONE" | "DISMISSED" | undefined> = {
  aberto: "OPEN",
  abertos: "OPEN",
  resolvido: "DONE",
  resolvidos: "DONE",
  dispensado: "DISMISSED",
  dispensados: "DISMISSED",
  todos: undefined,
};

async function findVehicle(text: string) {
  const plate = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const vehicle = await prisma.vehicle.findFirst({
    where: { OR: [{ id: text }, { plate }] },
    include: VEHICLE_INCLUDE,
  });
  if (!vehicle) throw new ValidationError("Veículo não encontrado. Busque com buscar_veiculos.");
  return vehicle;
}

const searchSchema = z.object({
  veiculo: z.string().trim().max(60).optional(),
  locacao: z.string().trim().max(60).optional(),
  situacao: z.string().trim().max(20).optional(),
  tipo: z.enum(["preventiva", "corretiva"]).optional(),
});

const KIND_BY_WORD = { preventiva: "PREVENTIVE", corretiva: "CORRECTIVE" } as const;

const registerSchema = z.object({
  veiculo: z.string().trim().min(1).max(60),
  descricao: z.string().trim().min(3, "diga o que precisa ser feito").max(2000),
  km: z.number().int().min(1, "informe o km do painel").max(MAX_MILEAGE),
  tipo: z.enum(["preventiva", "corretiva"], { message: "diga se é preventiva ou corretiva" }),
  servicos: z.array(z.enum(MAINTENANCE_SERVICES)).max(9).optional(),
  anexos: fileList(REQUEST_FILE_KINDS),
});

const resolveSchema = z.discriminatedUnion("acao", [
  z.object({
    pedido_id: z.string().trim().min(1).max(60),
    acao: z.literal("vincular_manutencao"),
    manutencao_id: z.string().trim().min(1).max(60),
  }),
  z.object({
    pedido_id: z.string().trim().min(1).max(60),
    acao: z.literal("dispensar"),
    motivo: z.string().trim().min(3, "diga o motivo").max(500),
  }),
]);

/**
 * "Pedidos de manutenção": someone saw the vehicle needs a service (the
 * customer in the portal, the team in the WhatsApp group). Recording and
 * resolving are ON by default (owner's call, 01/12/2026): Karina says it in
 * the group and it stays in the system.
 */
export const MAINTENANCE_REQUEST_TOOLS: AiTool[] = [
  {
    name: "buscar_pedidos_manutencao",
    title: "Buscar pedidos de manutenção",
    description:
      "Lista os pedidos de manutenção (o que alguém viu que o veículo precisa: \"trocar o óleo\", \"trocar a relação\") — em aberto primeiro. Filtros: veiculo (placa ou id), locacao (código LOC-… ou id), situacao (aberto, resolvido, dispensado ou todos; padrão: aberto) e tipo (preventiva ou corretiva). Cada um traz pedido_id, o tipo (pedidos antes de 05/12/2026 não têm), quem pediu, o km do painel, a locação/cliente da época e, se resolvido, a manutenção ou o débito que virou.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        veiculo: { type: "string", description: "Placa ou id" },
        locacao: { type: "string", description: "Código LOC-… ou id" },
        situacao: { type: "string", enum: ["aberto", "resolvido", "dispensado", "todos"] },
        tipo: { type: "string", enum: ["preventiva", "corretiva"] },
      },
    },
    async run(input) {
      const data = parse(searchSchema, input);
      const vehicleId = data.veiculo ? (await findVehicle(data.veiculo)).id : undefined;
      let rentalId: string | undefined;
      if (data.locacao) {
        const rental = await prisma.rental.findFirst({
          where: { OR: [{ id: data.locacao }, { code: data.locacao.toUpperCase() }] },
          select: { id: true },
        });
        if (!rental) throw new ValidationError("Locação não encontrada. Busque com buscar_locacoes.");
        rentalId = rental.id;
      }
      const word = (data.situacao ?? "aberto").toLowerCase();
      const status = word in STATUS_BY_WORD ? STATUS_BY_WORD[word] : "OPEN";
      const kind = data.tipo ? KIND_BY_WORD[data.tipo] : undefined;
      const items = await container.maintenanceRequests.list({ status, kind, vehicleId, rentalId });
      return {
        total: items.length,
        pedidos: items.slice(0, LIST_LIMIT).map((r) => ({
          pedido_id: r.id,
          situacao: MAINTENANCE_REQUEST_STATUS_LABELS[r.status] ?? r.status,
          pedido_em: day(r.createdAt),
          tipo: r.kind ? MAINTENANCE_REQUEST_KIND_LABELS[r.kind] : null,
          veiculo: `${r.vehicle.label} · ${r.vehicle.plate}`,
          locacao: r.rental ? `${r.rental.code}${r.customer ? ` (${r.customer.name})` : ""}` : null,
          o_que_precisa: r.description,
          servicos: r.services.map((s) => MAINTENANCE_SERVICE_LABELS[s] ?? s),
          km_do_painel: r.mileage,
          quem_pediu: `${r.requestedByName ?? "—"} (${MAINTENANCE_REQUEST_ORIGIN_LABELS[r.origin] ?? r.origin})`,
          virou_manutencao: r.maintenance
            ? {
                manutencao_id: r.maintenance.id,
                data: day(r.maintenance.performedAt),
                pago_pelo_cliente: r.maintenance.paidByCustomer,
                reembolso: r.maintenance.reimbursement
                  ? { reembolso_id: r.maintenance.reimbursement.id, situacao: r.maintenance.reimbursement.status }
                  : null,
              }
            : null,
          cobrado_do_cliente: r.customerDebt ? { debito_id: r.customerDebt.id, valor: r.customerDebt.amount } : null,
          motivo_da_dispensa: r.status === "DISMISSED" ? r.resolutionNote : null,
          link: gestao(`veiculos/${r.vehicle.id}?pedido=${r.id}`),
        })),
      };
    },
  },
  {
    name: "registrar_pedido_manutencao",
    title: "Registrar pedido de manutenção",
    description: `Registra um PEDIDO de manutenção — algo que o veículo precisa e ainda NÃO foi feito ("o cliente viu que precisa trocar a relação", "preciso trocar o óleo"). Campos: veiculo (placa ou id), tipo (preventiva = revisão por km que está chegando; corretiva = algo quebrou ou deu problema, ex.: bateu e quebrou o guidom — se não der para saber pela conversa, pergunte), descricao (o que precisa, nas palavras de quem pediu), km (o do painel) e anexos com a FOTO DO PAINEL (anexo_id + tipo painel-hodometro) — km e foto do painel são obrigatórios; sem a foto, peça para mandarem antes de propor. Fotos do problema vão como tipo foto; servicos é opcional (${MAINTENANCE_SERVICES.join(", ")}). A locação ativa do veículo (= o cliente) é ligada sozinha. Serviço JÁ FEITO não é pedido: use registrar_manutencao (com pedido_id, se ela resolve um pedido aberto). ${CONFIRM_NOTE}`,
    kind: "write",
    defaultOn: true,
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        veiculo: { type: "string", description: "Placa ou id" },
        descricao: { type: "string", description: "O que precisa ser feito" },
        km: { type: "integer", description: "Km do painel" },
        tipo: { type: "string", enum: ["preventiva", "corretiva"], description: "preventiva = revisão por km; corretiva = quebrou/deu problema" },
        servicos: { type: "array", items: { type: "string", enum: [...MAINTENANCE_SERVICES] } },
        anexos: {
          type: "array",
          description: "A foto do painel (painel-hodometro) é obrigatória",
          items: {
            type: "object",
            properties: { anexo_id: { type: "string" }, tipo: { type: "string", enum: [...REQUEST_FILE_KINDS] } },
            required: ["anexo_id", "tipo"],
          },
        },
      },
      required: ["veiculo", "tipo", "descricao", "km", "anexos"],
    },
    async prepare(input) {
      const data = parse(registerSchema, input);
      const vehicle = await findVehicle(data.veiculo);
      const files = await checkFiles(data.anexos);
      if (!files.some((f) => f.kind === "painel-hodometro")) {
        throw new ValidationError(
          "Falta a foto do painel (hodômetro): peça a foto e mande o anexo_id com tipo painel-hodometro.",
        );
      }
      const running = await prisma.rental.findFirst({
        where: { vehicleId: vehicle.id, status: "ACTIVE" },
        select: { code: true, customer: { select: { name: true } } },
        orderBy: { startDate: "desc" },
      });
      const open = await container.maintenanceRequests.list({ status: "OPEN", vehicleId: vehicle.id });
      const services = data.servicos ?? [];
      return {
        summary: `Registrar pedido de manutenção na ${vehicle.plate}: "${data.descricao}" (${data.km.toLocaleString("pt-BR")} km)`,
        details: {
          Veículo: vehicleLabel(vehicle),
          Locação: running ? `${running.code} (${running.customer.name})` : "nenhuma ativa",
          Tipo: MAINTENANCE_REQUEST_KIND_LABELS[KIND_BY_WORD[data.tipo]],
          "O que precisa": data.descricao,
          Serviços: services.length ? services.map((s) => MAINTENANCE_SERVICE_LABELS[s] ?? s).join(", ") : null,
          "Km do painel": data.km.toLocaleString("pt-BR"),
          Anexos: files.map((f) => `${f.kind} (${f.filename})`).join(", "),
          "Atenção — já em aberto neste veículo": open.length
            ? open.map((r) => `${day(r.createdAt)}: "${r.description}" (id ${r.id})`).join(" | ")
            : null,
        },
        payload: { vehicleId: vehicle.id, kind: KIND_BY_WORD[data.tipo], description: data.descricao, mileage: data.km, services, files },
      };
    },
    async execute(payload, ctx) {
      const p = payload as {
        vehicleId: string;
        kind?: "PREVENTIVE" | "CORRECTIVE";
        description: string;
        mileage: number;
        services: string[];
        files: { id: string; kind: string }[];
      };
      const created = await container.maintenanceRequests.create({
        vehicleId: p.vehicleId,
        origin: "ASSISTANT",
        kind: p.kind ?? null,
        description: p.description,
        services: p.services,
        mileage: p.mileage,
        requestedByUserId: ctx.userId,
      });
      const filed = await fileUnder("MAINTENANCE_REQUEST", created.id, p.files);
      // The files are stored: the team is told now.
      await container.maintenanceRequests.submit(created.id);
      const view = await container.maintenanceRequests.view(created.id);
      return {
        pedido_id: created.id,
        veiculo: view.vehicle.plate,
        locacao: view.rental ? `${view.rental.code}${view.customer ? ` (${view.customer.name})` : ""}` : "nenhuma ativa",
        anexos_guardados: filed,
        link: gestao(`veiculos/${created.vehicleId}?pedido=${created.id}`),
      };
    },
  },
  {
    name: "resolver_pedido_manutencao",
    title: "Resolver pedido de manutenção",
    description: `Fecha um pedido de manutenção em aberto (pedido_id de buscar_pedidos_manutencao): acao=vincular_manutencao com manutencao_id de uma manutenção JÁ registrada do mesmo veículo (o km e a foto do painel são copiados para ela), ou acao=dispensar com o motivo (cliente desistiu, não precisava). Para a manutenção que ainda vai ser registrada, use registrar_manutencao com pedido_id. Para cobrar do cliente, lancar_debito_cliente. ${CONFIRM_NOTE}`,
    kind: "write",
    // Owner's call (01/12/2026): resolving is born ON too, like registering.
    defaultOn: true,
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        pedido_id: { type: "string" },
        acao: { type: "string", enum: ["vincular_manutencao", "dispensar"] },
        manutencao_id: { type: "string", description: "Só em vincular_manutencao" },
        motivo: { type: "string", description: "Só em dispensar" },
      },
      required: ["pedido_id", "acao"],
    },
    async prepare(input) {
      const data = parse(resolveSchema, input);
      const request = await container.maintenanceRequests.view(data.pedido_id).catch(() => {
        throw new ValidationError("Pedido não encontrado. Busque com buscar_pedidos_manutencao.");
      });
      const what = `"${request.description}" (${request.vehicle.plate}, ${day(request.createdAt)})`;
      if (data.acao === "dispensar") {
        if (request.status !== "OPEN") throw new ValidationError("Só um pedido em aberto pode ser dispensado.");
        return {
          summary: `Dispensar o pedido ${what}: ${data.motivo}`,
          details: { Pedido: what, Motivo: data.motivo },
          payload: data,
        };
      }
      const m = await prisma.maintenance.findUnique({
        where: { id: data.manutencao_id },
        select: { vehicleId: true, performedAt: true, mileage: true },
      });
      if (!m) throw new ValidationError("Manutenção não encontrada. Busque com buscar_manutencoes.");
      if (m.vehicleId !== request.vehicleId) throw new ValidationError("A manutenção é de outro veículo.");
      if (request.status === "DISMISSED") throw new ValidationError("O pedido foi dispensado: reabra na tela antes.");
      return {
        summary: `Ligar o pedido ${what} à manutenção de ${day(m.performedAt)}`,
        details: {
          Pedido: what,
          Manutenção: `${day(m.performedAt)} (id ${data.manutencao_id})`,
          "Copia para a manutenção": `foto do painel${m.mileage == null ? ` e km ${request.mileage.toLocaleString("pt-BR")}` : ""}`,
        },
        payload: data,
      };
    },
    async execute(payload, ctx) {
      const data = payload as z.infer<typeof resolveSchema>;
      if (data.acao === "dispensar") {
        await container.maintenanceRequests.dismiss(data.pedido_id, data.motivo, ctx.userId);
        return { pedido_id: data.pedido_id, situacao: "Dispensado" };
      }
      const { copiedFiles } = await linkRequestToMaintenance(data.pedido_id, data.manutencao_id, ctx.userId);
      return {
        pedido_id: data.pedido_id,
        situacao: "Resolvido",
        manutencao_id: data.manutencao_id,
        anexos_copiados: copiedFiles,
        link: gestao(`manutencoes/${data.manutencao_id}`),
      };
    },
  },
];
