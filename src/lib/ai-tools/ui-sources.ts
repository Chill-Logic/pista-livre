/**
 * Where, on the management app, a person SEES the data a tool read — so the
 * chat can take them there ("Mostrar onde vi isso") and they learn where it
 * lives. Semantic targets (screen + id + section), never URLs: the SPA builds
 * the route and finds the section by its anchor. Pure: no imports.
 */
export type UiScreen =
  | "rental"
  | "customer"
  | "lead"
  | "maintenance"
  | "inspection"
  | "dashboard"
  | "finance"
  | "plans"
  | "contract_draft"
  | "finance_bills"
  | "finance_statement"
  | "finance_debts"
  | "debt"
  | "ai_usage"
  | "company";

export interface UiSource {
  screen: UiScreen;
  /** The record (rental, customer…); absent for list screens. A rental may come as its code (LOC-…) until the chat resolves it. */
  id?: string;
  /** Section of the screen (the SPA's `data-ai-anchor`), e.g. "charges". */
  section?: string;
  /** Extra for the route (e.g. the contract template). */
  params?: Record<string, string>;
  /** What the person sees in the tour bubble: "Locação LOC-1A2B · cobranças". */
  label: string;
  /** Why this place: "Aqui está o valor e a periodicidade do aluguel." */
  hint: string;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);

function rentalSource(id: unknown, code: unknown, section: string, hint: string): UiSource | null {
  const rentalId = str(id);
  if (!rentalId) return null;
  const tag = str(code) ? `Locação ${str(code)}` : "Locação";
  const where: Record<string, string> = {
    summary: "dados da locação",
    charges: "cobranças",
    reconciliation: "conciliação do aluguel",
    caution: "caução",
    billing: "forma e dia de cobrança",
    contracts: "contratos",
  };
  return { screen: "rental", id: rentalId, section, label: `${tag} · ${where[section] ?? section}`, hint };
}

/** One tool call → the places to show (none when the tool has no screen of its own). */
export function uiSourcesFor(tool: string, input: unknown, result: unknown): UiSource[] {
  const r = obj(result);
  const pick = (value: UiSource | null) => (value ? [value] : []);
  switch (tool) {
    case "ver_empresa":
      return [
        { screen: "company", section: "summary", label: "Empresa · dados", hint: "Razão social, CNPJ, contato e endereço da empresa." },
        { screen: "company", section: "documents", label: "Empresa · documentos", hint: "Contrato social, cartão CNPJ e os demais documentos da empresa." },
      ];
    case "ver_locacao":
      return pick(rentalSource(r.id, r.codigo, "summary", "Aqui ficam cliente, veículo, datas, valor e periodicidade do aluguel."));
    case "situacao_do_aluguel":
      return list(r.locacoes).flatMap((l) =>
        pick(rentalSource(l.locacao_id, l.locacao, "reconciliation", "A conciliação mostra o que venceu, o que foi pago e quanto falta.")),
      );
    case "buscar_cobrancas": {
      // The list says the rental's code; the input, its id or code (the route resolves a code).
      const q = obj(input);
      const code = str(list(result)[0]?.locacao);
      return str(q.locacao)
        ? pick(rentalSource(q.locacao, code ?? q.locacao, "charges", "Cada cobrança da locação, com vencimento, valor e situação."))
        : [{ screen: "finance", section: "to-collect", label: "Financeiro · a receber", hint: "A fila do que venceu e segue em aberto." }];
    }
    case "ler_contrato": {
      const q = obj(input);
      return pick(rentalSource(q.locacao, r.locacao, "contracts", "O contrato gerado, com o PDF e a situação da assinatura."));
    }
    case "ver_cobranca": {
      const rental = obj(r.locacao);
      return pick(rentalSource(rental.id, rental.codigo, "charges", "A cobrança está na lista de cobranças da locação."));
    }
    case "ver_cliente":
      return str(r.id)
        ? [{ screen: "customer", id: str(r.id), section: "summary", label: `Cliente ${str(r.nome) ?? ""}`.trim(), hint: "A ficha do cliente: contato, documentos e locações." }]
        : [];
    case "ver_lead":
      return str(r.id)
        ? [{ screen: "lead", id: str(r.id), label: `Lead ${str(r.nome) ?? ""}`.trim(), hint: "O lead no CRM, com o estágio e as atividades." }]
        : [];
    case "ver_manutencao":
      return str(r.id) ? [{ screen: "maintenance", id: str(r.id), label: "Manutenção", hint: "O registro da manutenção, com serviços e anexos." }] : [];
    case "ver_vistoria":
      return str(r.id) ? [{ screen: "inspection", id: str(r.id), label: "Vistoria", hint: "A vistoria com as fotos e a quilometragem." }] : [];
    case "inadimplencia":
      return [{ screen: "finance", section: "delinquency", label: "Financeiro · inadimplência", hint: "Vencidas em aberto, pagas com atraso e a taxa." }];
    case "painel":
    case "resumo_financeiro":
      return [{ screen: "dashboard", label: "Painel", hint: "Os números do mês, calculados pelo sistema." }];
    case "saldo_em_caixa":
      return [{ screen: "finance", section: "balances", label: "Financeiro · saldos", hint: "O saldo de cada conta (Asaas e banco), lido na hora." }];
    case "contas_do_mes":
      return [{ screen: "finance_bills", label: "Financeiro · contas do mês", hint: "Os custos fixos e gastos do mês, com o que já foi pago." }];
    case "extrato_bancario":
      return [{ screen: "finance_statement", label: "Financeiro · extrato", hint: "Cada entrada e saída das contas, com a descrição de vocês." }];
    case "buscar_dividas":
      return [{ screen: "finance_debts", label: "Financeiro · débitos", hint: "O que a empresa deve: credores, saldo e parcelas." }];
    case "ver_divida":
      return str(r.id)
        ? [{ screen: "debt", id: str(r.id), label: `Dívida · ${str(r.credor) ?? ""}`.trim(), hint: "A dívida inteira: saldo, juros, parcelas e pagamentos." }]
        : [];
    case "uso_da_ia":
      return [{ screen: "ai_usage", label: "Uso da IA", hint: "Quanto cada uso da IA custou, por pessoa e por origem." }];
    case "listar_planos":
      return [{ screen: "plans", label: "Planos", hint: "Os planos comerciais: valor, prazo e o que inclui." }];
    case "abrir_rascunho_contrato": {
      const id = str(r.rascunho_id);
      const link = str(r.link) ?? "";
      const rentalId = link.match(/locacoes\/([^/]+)\/contrato/)?.[1];
      const template = link.match(/modelo=([^&]+)/)?.[1];
      return id && rentalId
        ? [{ screen: "contract_draft", id: rentalId, params: template ? { modelo: decodeURIComponent(template) } : {}, label: `Contrato · ${str(r.locacao) ?? "rascunho"}`, hint: "O texto do contrato em revisão: o que a IA mudou aparece aqui." }]
        : [];
    }
    default:
      return [];
  }
}

/** The answer's places, in the order they were read, without repeats. */
export function collectUiSources(calls: { tool: string; input: unknown; result: unknown }[]): UiSource[] {
  const seen = new Set<string>();
  const out: UiSource[] = [];
  for (const call of calls) {
    for (const source of uiSourcesFor(call.tool, call.input, call.result)) {
      const key = `${source.screen}|${source.id ?? ""}|${source.section ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(source);
    }
  }
  return out.slice(0, 6);
}
