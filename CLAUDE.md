# CLAUDE.md — Pista Livre

Guia para o Claude Code (e para devs) trabalharem neste repositório. **Leia antes de mexer.**

## O que é

**Pista Livre** é uma plataforma de **gestão de locadora de veículos**. Backend + frontend num único app **Next.js** (App Router) rodando num **servidor Node customizado** (para hospedar WebSocket no mesmo processo), **PostgreSQL** via Prisma, **tempo real** via Socket.io, **webhooks** de Asaas (pagamento) e Clicksign (assinatura), e **armazenamento S3** para documentos/imagens. Deploy em **Railway**.

Login inicial (seed): `admin@pistalivre.dev` / `admin123`.

## Convenções (IMPORTANTES)

- **Código em inglês** (identificadores, comentários, nomes de arquivo). **Interface em português** (labels, botões, mensagens de validação, PDFs, 404). Rótulos de enum PT ficam em `src/lib/labels.ts` — o domínio guarda os códigos em inglês.
- **URLs em português**, prefixadas por **`/gestao`** (área administrativa) e **`/area-cliente`** (portal do locatário). Dois logins separados: **`/gestao/entrar`** (staff) e **`/area-cliente/entrar`** (cliente). Endpoints técnicos em `/api/*` ficam em inglês.
- **Datas/horas**: servidor roda em UTC. **Timestamps** (createdAt, lastLoginAt, vistoria) formatam em **America/Sao_Paulo**; **datas de calendário** (startDate/endDate, dueDate, validade CNH, `performedAt` de manutenção) formatam em **UTC** (evita deslizar de dia). Helpers em `src/lib/format.ts`: `formatDate`/`formatDateTime` (Brasília) e `formatCalendarDate` (UTC).
- **Arquitetura hexagonal (ports & adapters)** + **Atomic Design** no front. Ver abaixo.
- **Slugs são gerados programaticamente** (`slugify` em `src/core/shared/slug.ts`), nunca digitados pelo usuário.
- Confirmações de ação usam **Dialog (shadcn)**, nunca `confirm()` nativo.
- **Brand**: seguir SEMPRE `docs/brand-tokens.md` (vermelho `#E4141B`, regra 60/30/10; erro é um vermelho fechado mais escuro, nunca o vermelho de ação). Tokens como CSS vars HSL do shadcn em `src/app/globals.css`.

## Arquitetura

```
src/
  core/        DOMÍNIO — entities, use-case services e PORTS (interfaces).
               Não conhece Next, Prisma, Socket.io, Asaas, Clicksign, S3.
    vehicles/ vehicle-types/ categories/ brands/ models/
    customers/ rentals/ contracts/ inspections/ maintenances/
    suppliers/ financings/ documents/ document-categories/ users/
    payments/ webhooks/ analytics/
    ports/     EventBus, FileStorage, PdfGenerator, HtmlPdfRenderer,
               TemplateRenderer, PaymentGateway, SignatureProvider, PasswordHasher.
    shared/    errors, pagination, slug, cpf, domain-events.
  infra/       ADAPTERS que implementam os ports (Prisma repos, LocalFileStorage +
               S3FileStorage, pdf-lib, Puppeteer (HTML→PDF), Handlebars,
               Socket.io bus, Asaas, Clicksign, BcryptHasher)
               + composition root `container.ts` (ÚNICO lugar que conhece concretos).
    config/    env.ts (validação zod), company.ts (dados da LOCADORA p/ contratos).
  app/         APRESENTAÇÃO (thin) — RSC, server actions, route handlers.
    gestao/            layout com sidebar + páginas da área de gestão
      entrar/          login do staff (fora do shell — layout renderiza nu)
      (painel = dashboard de analytics + simulador)
      veiculos/ (+ [id]/vistorias/) clientes/ locacoes/ (+ [id]/contrato/)
      modelos/ (contrato+vistoria) modelos-contrato/ modelos-vistoria/
      manutencoes/ (+ [id] · [id]/editar · nova) vistorias/
      fornecedores/ (+ [id] · novo) documentos/ usuarios/
    area-cliente/      portal do locatário (mobile-first, sem sidebar)
      entrar/  senha/  locacoes/[id]/ (+ vistorias/nova)
    api/               auth, health, files/[...key], vehicles/[id]/datasheet, webhooks/*
  middleware.ts  Gate de rota (edge): protege /gestao e /area-cliente por `kind`,
                 com bounce cruzado idempotente (staff↔cliente) e callbackUrl.
  components/  atoms/ (shadcn ui) · molecules/ · organisms/
  lib/         auth (Auth.js v5) + auth.config (edge-safe) + customer-auth,
               safe-redirect, utils (cn), http/action error mapping,
               socket-client, labels, format, masks, chart, maintenance-view.
server.ts      Servidor customizado: handler do Next + Socket.io no mesmo processo.
```

Trocar um adapter (ex.: storage local → S3, Asaas → outro gateway) é **uma linha** em `src/infra/container.ts`; o domínio não muda. Serviços dependem de abstrações (DIP), ports pequenos (ISP), adapters intercambiáveis (OCP/LSP).

**UI = Atomic Design + shadcn/ui (obrigatório):** páginas compõem `organisms`/`molecules`; **nada de primitivos** (`<input>/<select>/<table>/<button>`) nas páginas. Atoms são shadcn (Radix + cva + `cn`).

### Gotchas de servidor customizado + Next (já resolvidos, manter em mente)
- **instanceof quebra entre bundles**: o mapeamento de erro faz duck-typing em `code`/`httpStatus` (`core/shared/errors.ts`), não em `instanceof`.
- **Singleton module-scoped é invisível entre grafos de módulo**: a instância do Socket.io vive no `globalThis` (`infra/events/socket-registry.ts`). Faça o mesmo para qualquer novo singleton cross-graph.
- **`prisma migrate dev`/`reset` são bloqueados para agentes** (interativos). Gere migrations com `prisma migrate diff --from-schema-datasource ... --to-schema-datamodel ... --script` num `prisma/migrations/<ts>_nome/migration.sql` e aplique com `migrate deploy`.
- **PDF de contrato usa Chromium (Puppeteer)**: o `Dockerfile` instala `chromium` + `fonts-liberation` (fonte Arial) e seta `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium` (+ `PUPPETEER_SKIP_DOWNLOAD=1`). Imagem ~+300MB. `HtmlPdfRenderer` é um port — dá pra trocar por microserviço (ex.: Gotenberg) sem tocar no domínio.
- **`serverActions.bodySizeLimit` = 64mb** (`next.config.ts`) — uploads de documentos/fotos de vistoria passam por Server Actions. O upload em lote de documentos manda **um arquivo por request**; a vistoria manda várias fotos num submit só.
- **Dev restart invalida Server Actions abertas no browser**: ao reiniciar o dev, os IDs de Server Action mudam e abas antigas dão `UnrecognizedActionError`. É só dar refresh (não ocorre em produção).
- **React 19 reseta `<form action>` após submit** (apaga uncontrolled inputs, inclusive no erro). Use o wrapper **`ActionForm`** (`components/molecules/action-form.tsx`) — submete via `onSubmit` + `startTransition`, preservando os valores. Todos os forms de entrada já usam; exceção: `user-password-form` (nativo, usa `ref` p/ limpar no sucesso).
- **Dois logins convivem com os layouts guardados sem route group**: o `middleware.ts` é o guarda; os layouts (`gestao/`, `area-cliente/`) só decidem shell-vs-página-nua pela presença/`kind` da sessão. Assim `/gestao/entrar` e `/area-cliente/entrar` renderizam nus (o layout só monta o shell quando há sessão do realm certo). Redireciono cruzado (admin→/area-cliente cai em /gestao e vice-versa) vive no middleware.
- **Adicionar valor a enum Postgres** (ex.: `DocumentOwnerType += MAINTENANCE`): `ALTER TYPE "X" ADD VALUE 'Y';` numa migration própria; não use o valor novo na mesma migration (PG não deixa dentro da mesma transação).

## Modelo de dados (Prisma)

- **VehicleType** (Carro/Moto/Van) → **Category** (Hatch, Sedan, Street…) — tabelas, escopadas.
- **Brand** → **Model** (find-or-create por slug) — "Toyota"/"toyota" viram uma marca só; modelo escopado à marca.
- **Vehicle**: `plate`, `modelId`, `categoryId`, `year`, `chassis` (VIN único), `renavam` (único), `color`, `status`. `rate`/`ratePeriod`/`mileage` ainda existem na tabela mas **não são mais usados** — preço mora na **Rental** e km vem das **vistorias** (não coletados no form/detalhe/ficha).
- **Customer**: `name`, `email` (único), `phone`, `document` (CPF, único), `nationality` (assumido "Brasileiro(a)"), `maritalStatus`, `profession`, `rg`, `driverLicense` (CNH) + `driverLicenseIssuedAt`/`driverLicenseValidUntil` (**capturados no fluxo de contrato**, reusados; `isCnhValid` bloqueia geração sem CNH válida), endereço (`addressLine`, `addressNumber`, `neighborhood`, `complement`, `city`, `state`, `zip`). **Portal**: `passwordHash?` (null = senha é o CPF) e `lastLoginAt?`. `excludeFromMetrics` (bool) tira as cobranças dele da inadimplência (ex.: cliente de teste que sujou a base). NÃO é unificado com User.
- **Rental**: `code` (único, `LOC-…`), `customerId`, `vehicleId`, `startDate`, `endDate?`, `rate` + `ratePeriod`, `paymentMethod?`, `paymentWeekday?`, caução (`cautionType` FIXED/WEEKLY/INSTALLMENTS + `cautionTotal`/`cautionInstallmentValue`/`cautionWeekday`/`cautionInstallments` Json), `status` (RentalStatus), `source` (SYSTEM/MANUAL=retroativo), `notes`. Ativar (SYSTEM) coloca o veículo em RENTED; encerrar volta a AVAILABLE.
- **ContractTemplate**: `bodyHtml` (base com `{{vars}}` + slot `{{{caucaoClause}}}`), `caucaoClauses` (Json: HTML por CautionType), `version`, `active`. **Contract**: snapshot (`renderedHtml` + `variables` Json), `documentId` (PDF como Document RENTAL), `status`/`provider`/`externalId`/`signUrl`/`signedAt` (assinatura = Fase de integração).
- **InspectionRequirement** (por VehicleType: fotos rotuladas + checks; km é built-in), **Inspection** (por veículo, `rentalId?`, `performedBy` LESSOR/LESSEE, `performedByUserId?`/`performedByCustomerId?`, `mileage`), **InspectionItem** (fotos via Document `ownerType=INSPECTION`; checks inline), **InspectionPolicy** (cadência singleton: full/km em dias, km, por manutenção).
- **Maintenance** — por veículo (`vehicleId`), `rentalId?`, `type` (MaintenanceType PREVENTIVE/CORRECTIVE/REVISION/OTHER), **`performedAt`** (dia da manutenção → permite retroativo), `services` (String[] de códigos) + `serviceDetails` (Json: especificação por serviço, ex.: `{ FLUIDS: "Óleo 20w50" }`), `mileage?`, `cost?`, `provider?` (oficina), `description?`, `performedByUserId?`. Anexos (recibo/NF/comprovante…) via Document `ownerType=MAINTENANCE`.
- **Supplier** (`scope` COMPANY/VEHICLE, `monthlyAmount`, `active`) — COMPANY é custo fixo da operação (o próprio valor conta); VEHICLE é o **basal**. **VehicleSupplier** (vínculo veículo↔fornecedor com `monthlyAmount` **por veículo** — é ESSE valor que conta na projeção; editável direto no veículo ou propagável a todos/alguns). **Financing** (por veículo: `monthlyAmount`, `remainingInstallments`, `active`) — só os ativos contam; na projeção pesa por `min(horizonte, remaining)`.
- **Document** — **POLIMÓRFICO**: `ownerType` (VEHICLE/CUSTOMER/RENTAL/INSPECTION/MAINTENANCE/**SUPPLIER**) + `ownerId`. `uploadedByCustomerId?` marca upload feito pelo cliente no portal (habilita ele gerenciar só o que enviou). "Espécies" em **DocumentCategory** escopadas por ownerType.
- **User**: `name`, `email` (único), `passwordHash`, `role` (ADMIN/AGENT), `cpf?` (obrigatório nas validações; coluna nullable p/ legado), `lastLoginAt?`.
- **Payment** — cobrança (elo fino com o Asaas). `rentalId?` (**null = avulsa**, só cliente — emitida no Financeiro ou reconciliada do painel). Além de `purpose`/`method`/`status`/`amount` (ORIGINAL)/`dueDate` (ORIGINAL)/`externalReference`: `customerId` (elo direto p/ métricas), `finePercent`/`interestPercent` (multa/juros enviados na criação, default **10%**/**1% ao mês**), e a **liquidação** `paidValue`/`netValue` (líquido repassado, i.e. menos taxas Asaas)/`paidAt` (preenchidos pelo webhook — com amount/dueDate originais dá pra medir atraso/inadimplência SEM query no Asaas; `paidValue−netValue` = taxa retida). **WebhookEvent** — log idempotente.
- **WalletMethod** — carteira do cliente (N por cliente): `type` (PIX; **CARD scaffold só no schema, fora da UI**), `isDefault`, e p/ PIX `pixKey`/`pixKeyType` + snapshot validado (`ownerName`/`ownerDocument` mascarado/`bank`/`validatedAt`). Validado no cadastro via DICT; é o destino dos reembolsos (`ReimbursementRequest.walletMethodId`/`pixOwnerName`).

Migrations em `prisma/migrations` (escritas à mão como SQL aditivo — ver gotchas). Dois seeds: **`prisma/seed-config.ts`** (`db:seed:config`, **idempotente**, RODA em prod no boot) — tipos/categorias/marcas/modelos, **categorias de documento** (VEHICLE/CUSTOMER/RENTAL/MAINTENANCE/SUPPLIER), template de contrato base, requisitos de vistoria e política; e **`prisma/seed.ts`** (`db:seed`, dev-only) que faz o config + admin + **veículos de exemplo**. ⚠️ Só os **veículos de exemplo/admin** não vão pra prod; a config de documento/vistoria/contrato **é seedada em prod**.

## Feito

- **Auth** (Auth.js v5, JWT). **Dois realms** sobre o mesmo cookie via `kind` na sessão (`user`/`customer`) — **sem unificar entidades**. Dois providers: staff (`credentials`, e-mail) e cliente (`customer`, e-mail **ou** CPF; senha inicial = CPF). `middleware.ts` protege as duas áreas e faz **bounce cruzado idempotente** + `callbackUrl` (deep link volta ao destino após login). **Último acesso** (usuário e cliente) atualiza no login e por atividade (throttle 5 min no layout).
- **Veículos**: listar/filtrar (tipo+status+busca), **criar/editar/excluir** (excluir apaga os documentos do veículo — banco + bucket, sem órfão). Form com **combobox criável** (marca/modelo/ano). Transições de status com regras. Ficha técnica em **PDF**. Km vem das vistorias.
- **Clientes**: CRUD com **máscaras** (CPF com validação de dígito, RG, telefone, CEP), **busca de CEP (ViaCEP)** autopreenchendo endereço, estado civil por select, nacionalidade fixa. CNH capturada no fluxo de contrato (ver Contratos). Documentos do cliente (`ownerType=CUSTOMER`).
- **Locações**: CRUD (normal e **retroativo/histórico** via `source=MANUAL`), preço/periodicidade/forma+dia de cobrança na locação, **caução dinâmica** (fixa/semanal/entrada+saldos, com editor de parcelas). Painel de status em tempo real; acoplamento com status do veículo. Documentos da locação (`ownerType=RENTAL`).
- **Modelos** (`/gestao/modelos`): tela unificada com **modelos de locação/contrato** + **modelos de vistoria** (requisitos por tipo) + cadência. Detalhe/edição ainda sob `modelos-contrato/*` e `modelos-vistoria/*`.
- **Contratos**: modelos gerenciáveis (editor TipTap). Gerar da locação → escolher modelo → **preview editável (TipTap)** → **PDF (Puppeteer/Chromium, Arial)** congelado como snapshot + anexado à locação. **Bloqueio**: só gera com CNH válida (capturada no fluxo, persistida no cliente, reusada, re-pedida só se vencida). Na locação, documentos de categoria "Contrato"/"Contrato assinado" aparecem na seção **Contratos** (não na lista genérica). O **CRLV do veículo aparece SEMPRE na locação** (staff e portal do cliente, readonly).
- **Vistorias**: por veículo, requisitos por tipo, fluxo guiado (bloco/input por requisito + km obrigatório + checks), histórico antigo→novo, km atual derivado, detalhe com fotos. **Lista global** em `/gestao/vistorias` e seção na locação, **diferenciando** vistoria de locação vs avulsa e agente vs locatário. Fotos via Document `ownerType=INSPECTION`.
- **Manutenções** (`/gestao/manutencoes`): por veículo e/ou locação, tipo, **data (retroativo)**, serviços marcáveis **com especificação por serviço**, km, valor (`MoneyField`), oficina (**combobox criável**), descrição; **anexa N documentos** (recibo/NF/comprovante…, `ownerType=MAINTENANCE`). Lista global, detalhe, **editar** e **excluir** (limpa anexos). Seções + botão no veículo e na locação. O **km do veículo** unifica a leitura mais recente entre vistorias e manutenções.
- **Fornecedores/Financiamentos** (`/gestao/fornecedores` + seções na tela do veículo): CRUD de fornecedores (empresa/veículo); vincular veículos e **propagar** o valor a todos/alguns; **financiamentos por veículo** (parcela + parcelas restantes + ativo). Contrato/NF do fornecedor via Document `ownerType=SUPPLIER`. Alimentam a projeção (custo fixo da empresa + custo por veículo + financiamento).
- **Painel** (`/gestao`): **dashboard de analytics** — KPIs, donuts (frota/tipo), séries mensais (manutenções×vistorias, gasto), custo por veículo/serviço/oficina, tabela de manutenção por veículo. **"Projeção de Faturamento, Lucro e Despesas" (frontend-only)** (`components/organisms/operation-simulator.tsx`): começa semeada com os custos **reais** (fornecedores do veículo, financiamentos ativos, overhead da empresa); por moto edita-se aluguel/manutenção/fornecedor/financiamento (moto **não alugada não gera manutenção**, só fixos); **"+ Adicionar veículo"** simula aquisições (com Qtd.); período por **quantidade de meses** (botões + Personalizado); campos com **máscara de dinheiro** (`MoneyInput`); **estado serializado na URL** (`?sim=base64`) + **Copiar link** para compartilhar. Por veículo mostra **faturamento**, **lucro com margem** (% sobre o próprio faturamento) e **participação** (% do total em faturamento/despesa/manutenção — sem % de lucro, que é enganosa sobre um total líquido). Não usa receita real (sem controle de adimplência); manutenção default = pior moto ÷ meses (conservador). Charts SVG/CSS próprios (`components/molecules/{donut-chart,hbar-list,time-bars}`), sem dependência.
- **Documentos (polimórficos)**: **upload em lote** (dropzone: arrastar/escolher/câmera; tipo por arquivo), **editar**, **excluir** (com **seleção múltipla**), **visualizar (olho)** e **baixar**. Página **Documentos** = navegador de pastas com **breadcrumbs**, cobrindo **todos** os ownerTypes; Vistorias/Manutenções aninham por **veículo → evento (data) → categoria**.
- **Tempo real**: eventos de domínio publicados via Socket.io (infra pronta). O feed de atividade foi removido do painel (virou dashboard); o componente segue no código para uso futuro.
- **Cobranças, NF e Financeiro (Asaas)** — integração de pagamentos construída:
  - **Clientes ↔ Asaas**: `Customer.asaasCustomerId` (find-or-create por CPF); tela única de Clientes com **presença** (Só aqui/Em ambos/Só no Asaas), **importar** os que só existem no Asaas, **aviso de conciliação** (mesmo CPF sem vínculo). Criar/editar cliente **faz upsert no Asaas** (perfil completo, pré-requisito de NF). Seção **"Histórico de cobranças"** (read-through) na tela do cliente.
  - **Cobrança avulsa** na locação (`Payment` com `purpose` CAUTION/RENT/FINE/OTHER + `externalReference=rentalId`): finalidade, forma (PIX/Boleto), valor, vencimento, **multa (%) e juros (% ao mês)** editáveis (default **10%/1%**); **descrição padrão** read-only (`buildChargeDescription`: ALUGUEL {periodicidade}/veículo+ano/placa/código). **Caução** com **preview** derivado da config (`planCautionCharges`) e datas editáveis. **QR pix** inline (com blur+regerar na expiração). **Editar/excluir** cobrança **nos 2 lados** (PUT/DELETE + webhooks `PAYMENT_UPDATED`/`PAYMENT_DELETED`). Dedup ao emitir caução. **Multa/juros aplicam-se a TODO fluxo de geração** (avulsa/caução/automação) — o default mora em `BillingService.createCharge` (`DEFAULT_FINE_PERCENT`/`DEFAULT_INTEREST_PERCENT`), então até o job de aluguel emite com multa/juros; o Asaas recebe `fine{value,PERCENTAGE}`+`interest{value}`.
  - **Liquidação e inadimplência**: o webhook de pagamento (RECEIVED/CONFIRMED) grava `paidValue`+`paidAt` no `Payment` **sem** tocar amount/dueDate originais. Card **"Inadimplência"** na tela Financeiro (dado LOCAL, `BillingService.getDelinquencyStats`): vencidas em aberto (R$ + qtd), a vencer, pagas em atraso (qtd + média de dias), **taxa** e **vencido por finalidade**. **Vencido é por STATUS ou por DATA** (PENDING com vencimento no passado conta como inadimplência, sem esperar o Asaas virar OVERDUE). Exclui cobranças de clientes com `excludeFromMetrics` (casado por `Payment.customerId` OU `rental.customerId`, cobrindo cobranças antigas sem customerId).
  - **Backfill/reconciliação** (`BillingService.backfillCharges` + botão "Sincronizar do Asaas" no card): pagina TODAS as cobranças do Asaas e faz **upsert** dos `Payment` locais (status + liquidação) — captura o que foi criado no painel, antes do tracking, ou cujo webhook a gente perdeu. Cobrança nova só é importada se o `externalReference` casar com uma locação nossa (Payment exige rental); o resto é reportado como "ignorada".
  - **Automação de aluguel** (opt-in por locação, `autoBillingEnabled` + `rentBillingTiming` pré/pós-pago — default pós-pago, no contrato): job in-process (`server.ts`, on boot + 6h, idempotente/dedup local) cria a próxima cobrança por periodicidade só em locações **ACTIVE + habilitadas**; habilitar via modal que mostra/edita a **1ª cobrança**. `nextRentDueDate`/`addRentPeriod`.
  - **NF (NFS-e)**: emitir por finalidade (Aluguel agrega o **mês** = soma das cobranças de aluguel; Caução = soma), valor editável, descrição padrão; **cancelar**; lista read-through (status + PDF) na locação (filtrada por `externalReference`) e no cliente (rotulada por locação, com **vincular à locação** p/ NFs avulsas). Fiscal em `src/infra/config/fiscal.ts` + serviço municipal por env (`ASAAS_MUNICIPAL_SERVICE_CODE/NAME`; sandbox 15.03 / **prod 150307**). NBS em `taxes.nbsCode`.
  - **Vincular cobrança à locação**: como nas NFs, cobranças do Asaas sem `externalReference` (criadas fora do sistema) ganham um **"Vincular"** na tela do cliente (`setChargeExternalReference` → `PUT /payments/{id}`). Diferente da NF, cobrança aceita o update em **qualquer status** (pendente ou paga — testado).
  - **Tela Financeiro** (`/gestao/financeiro`, item próprio na sidebar): **saldo** + **extrato** read-through com **filtro por período** (`inicio`/`fim`), **tamanho de página** selecionável (10/20/30/50/100) e **paginação** (`offset`, `listTransactions({offset,limit,startDate,finishDate})` → `{items,hasMore}`). **Exportar** (`GET /api/finance/export?formato=csv|pdf|xlsx`, staff-only, pagina até 5000 linhas): **CSV** (BOM+`;` pro Excel BR), **PDF** (reusa o `PuppeteerHtmlPdf` — HTML→PDF, sem dep nova) e **Planilha xlsx** (`exceljs`, com numFmt R$ e autofilter). O "Tipo" do extrato é traduzido (`transactionTypeLabel`; desconhecidos caem num prettify). **Emitir cobrança / Emitir NF avulsas** ali mesmo (`StandaloneChargeDialog`/`StandaloneInvoiceDialog`): cliente por busca (`CustomerCombobox`, obrigatório — Asaas exige), **locação opcional**, finalidade caução/aluguel/outro (em "outro" ou sem locação a descrição é genérica/livre). Ficava no painel, mas poluía → tela dedicada.
  - **Carteira do cliente (`WalletMethod`)**: cada cliente tem uma **carteira** de métodos pix, **validados no cadastro** via DICT (`PaymentReadPort.lookupPixKey` → `GET /pix/addressKeys/external`, grátis, só rate-limit) — guardamos o **snapshot do titular** (nome/banco/CPF-CNPJ mascarado), então o destino é sempre confirmado. Gerenciável **pelo cliente** (portal "Minha carteira") **e pelo staff** (tela do cliente — útil pra backfill): adicionar (valida), definir padrão, remover. `WalletService` usa `PaymentReadPort` (não persiste chave sem validar). **Cartão é scaffold só no schema (`WalletMethodType.CARD` + campos `card*`) — NÃO exposto na UI** (front é 100% pix; nem cliente nem agente veem cartão hoje).
  - **Reembolso (pix out)**: `ReimbursementRequest` (domínio próprio) — cliente **solicita no portal** escolhendo uma **chave da carteira** (validada; sem digitar chave no pedido — mostra "vai para: Fulano — Banco X"; congela `walletMethodId`+`pixOwnerName`), bloqueado se encerrada; se não tem chave, avisa pra cadastrar em "Minha carteira". Staff analisa em **`/gestao/reembolsos`** (fila "Aguardando análise" + histórico, já com destinatário **✓ validado**): **Aprovar** dispara `POST /transfers` (pix out; confirma valor+destino antes) e grava `transferId` (elo fino), **Recusar** usa um **checklist do que faltou** (Recibo/NF/Comprovante/Orçamento/Foto/Valor — `REIMBURSEMENT_MISSING_ITEMS`, sem tabela nova) + observação livre, compostos no `staffNote` que o cliente vê; ele então **ajusta e pede de novo** (o botão vira "Pedir de novo"). Status `PENDING→APPROVED→PAID/FAILED` ou `REJECTED`; a **transferência move dinheiro só por ação do staff**, nunca automático. `ReimbursementService` (approve/reject/request/syncFromTransferWebhook). Cliente **nunca** apaga/edita cobrança — reembolso é o único caminho de devolução. Webhook **TRANSFER_*** agora é **classificado** (`kind:"transfer"`) e liquida o pedido (→ PAID/FAILED) + **websocket** (`reimbursement.created/updated`). Na **aprovação** o staff pode **corrigir a chave pix** (escape raro) e **ver os anexos da manutenção** (recibo/valor) quando o pedido veio de uma manutenção.
  - **Reembolso a partir da manutenção**: o **cliente registra a manutenção que ELE pagou** no portal (custo + descrição + **recibo** obrigatório; `Maintenance.performedByCustomerId`, `type=CORRECTIVE`), e na row clica **"Pedir reembolso"** com **valor travado no custo** (o servidor re-deriva do `Maintenance.cost`, nunca confia no cliente). `ReimbursementRequest.maintenanceId` (elo p/ rastrear + mostrar recibo na aprovação); **1 pedido vivo por manutenção** (`findActiveByMaintenanceId`; um recusado pode ser refeito). Botão genérico "Solicitar reembolso" (avulso) segue existindo.
  - **Read-through** vs **elo fino** vs **fluxo de domínio**: só persistimos `Payment` (elo) e o vínculo; saldo/extrato/NF/cobranças-do-Asaas vêm ao vivo. `PaymentReadPort` (novo) + `PaymentGateway` (write on-demand) + `BillingService`. **Sem** subscriptions, **sem** mirror de ledger. **`env.ts` carrega `.env`/`.env.local` com parser literal** (dotenv-expand do @next/env e `${}` do compose corrompem chaves com `$`, como `$aact_` do Asaas). Segredos de provider (ASAAS_*/CLICKSIGN_*) NÃO vão via `${}`/`env_file` do compose.
- **Webhooks**: `POST /api/webhooks/asaas` e `/api/webhooks/clicksign` com verificação de assinatura/HMAC + idempotência (`provider+eventId` único). O de Asaas **classifica** o evento (`payment` → cobrança, `transfer` → reembolso, `invoice` → NF, resto `ignored`) e faz **ACK-and-ignore** (200 + status `IGNORED`) pro que não trata, pra nunca travar a fila de entrega; todo webhook tratado publica evento no **websocket** (telas vivas). `INVOICE_*` não persiste nada (status é read-through) — só emite `invoice.updated` (`InvoicesLiveRefresh` nas telas com NF: portal home, cliente, locação).
- **Storage**: port trocável — `LocalFileStorage` ou `S3FileStorage` (S3-compatível, ex.: Railway/T3). Arquivos **nunca** são estáticos públicos; são servidos pela rota autenticada **`/api/files/[...key]`** (`?dl=1&name=` força download). Bucket privado.
- **Usuários**: criar/editar/excluir + **troca de senha exigindo a senha atual**. **CPF** no cadastro (obrigatório nas validações) e **último acesso** (lista + detalhe).
- **Portal do cliente** (`/area-cliente`, mobile-first, sem sidebar): login por e-mail/CPF (senha inicial = CPF, trocável). **Home = hub financeiro**: além das locações, mostra **todas as cobranças dele** (com **QR pix + copia-e-cola** pra pagar, ao vivo via `payment.*`) e suas **NFs AUTORIZADAS** (PDF) — read-through por `asaasCustomerId` ("se cobro/emito NF pra ele, ele vê"). **O cliente só vê NF autorizada** (nunca pendente/agendada nem cancelada), no home E na locação. Na locação vê detalhes (sem origem/observações), status (sem transicionar), **contrato + CRLV** (readonly), **notas fiscais** (só autorizadas desta locação), **vistorias** (realizar + lista), **manutenções** (registrar a que ele pagou + **anexar** docs escolhendo o tipo + pedir reembolso — ver acima). Home também tem **"Minha carteira"**: cadastra/valida chaves pix (destino dos reembolsos). Na locação: **documentos da locação (só leitura)** e **reembolsos** (solicitar + lista com status). Reembolso **recusado** pode ser **ajustado e refeito** ("Pedir de novo" + motivo da recusa na row + anexar recibo que faltou). Só anexa/gerencia **o que ele mesmo** enviou (`uploadedByCustomerId`) e só apaga vistoria que **ele** fez (`performedByCustomerId`); **não anexa doc avulso na locação** (não há um hoje — recibo vai na manutenção, foto na vistoria). Tudo bloqueado se a locação encerrou.
- **UI**: shadcn + Atomic Design, tema **claro/escuro/sistema** (toggle na sidebar), sidebar colapsável, responsivo, dentro do brand.

### Permissões (mínimo, sem perfis elaborados ainda)
- **Admin**: gerencia usuários (a si e a todos): criar, editar dados/perfil, trocar senha (própria), excluir.
- **Agente**: faz tudo o mais que o admin faz, **exceto** criar/editar/excluir OUTROS usuários. Pode editar/excluir a **própria** conta e trocar a **própria** senha, mas **não pode mudar o próprio perfil** (evita auto-promoção).
- Enforcement nas server actions (`src/app/gestao/usuarios/actions.ts`); a UI só espelha. **Ainda não há perfis de permissão além disso** — próximo passo é generalizar.
- **Cliente (portal)**: só enxerga as **próprias** locações (checagem `rental.customer.id`); readonly nas encerradas; só apaga/edita documentos que ele mesmo anexou e vistorias que ele mesmo fez. Enforcement em `src/app/area-cliente/actions.ts`.

### Segurança (defesa em profundidade, não só o middleware)
O `middleware.ts` guarda as ROTAS (edge, por `kind`), mas **não cobre `/api/*`** e não deve ser a única barreira. Regras:
- **Toda server action de gestão chama `assertStaff()`** (`src/lib/staff-auth.ts` — `getStaff`/`requireStaff`/`assertStaff`/`assertAdmin`) como PRIMEIRA linha dentro do `runAction`, mesmo já protegida pelo middleware. Aprovar reembolso (pix out) e emitir/editar/excluir cobrança/NF **nunca** dependem só do gate de rota. Ações do portal usam `getCustomer()`/`ownRental()` e **re-derivam valor/destino no servidor** (nunca confiam no cliente).
- **Route handlers se defendem sozinhos** (middleware não os cobre): `/api/files/[...key]` autoriza por **dono** (staff lê tudo; cliente só docs dele — resolve `Document` por `storageKey` e checa a cadeia ownerType→dono, ver `customerCanRead`); `/api/vehicles/[id]/datasheet` é **staff-only**; `/api/finance/export` staff-only.
- **Rate limiting in-process** (`src/lib/rate-limit.ts`, Map no `globalThis` — single-process no Railway, sem Redis): **login** trava 5 tentativas erradas por identificador por 15 min (crítico: senha inicial do cliente = CPF); **lookup DICT de chave pix** limita consultas por cliente/staff (evita enumeração — o lookup é grátis mas rate-limited no Asaas).
- **Webhooks**: Asaas por **token** (agora `timingSafeEqual`), Clicksign por **HMAC** (`timingSafeEqual`), ambos **fail-closed** + idempotência (`provider+eventId`). Eventos não tratados = **ACK 200 + IGNORED** (nunca travar a fila).
- **Socket.io autenticado + salas** (`src/lib/socket-auth.ts` decodifica o JWT da sessão no handshake via `next-auth/jwt`; conexão anônima é **rejeitada**): staff entra na sala `staff` (vê tudo); cliente entra em `customer:<id>` e **só recebe eventos dele**. O `SocketEventBus` emite pro `staff` sempre e pra `customer:<id>` quando o payload tem `customerId` (por isso `payment.*`/`invoice.updated` passaram a carregar `customerId`). Sem isso, eventos de todos vazavam pra qualquer socket.

### Criptografia de PII em repouso (nível de aplicação — NÃO é E2EE)
E2EE não cabe aqui: o servidor é ponta ativa (renderiza RSC, calcula métricas, gera PDF, fala com o Asaas) — precisa ler os dados. O que fazemos é **cifrar colunas sensíveis no app** pra reduzir o estrago de um vazamento de banco/backup. `src/infra/crypto/field-cipher.ts` (`FieldCipher` + singleton `fieldCipher`): **AES-256-GCM**, formato `enc:v1:<iv>:<tag>:<ct>` (base64, versionado p/ rotação). Chave em `FIELD_ENCRYPTION_KEY` (32 bytes base64).
- **Cifrado hoje** (feito nos repositórios Prisma, no boundary de persistência — o domínio guarda plaintext e não sabe): `Customer.document` (CPF), `rg`, `driverLicense` (CNH), endereço (`addressLine`/`addressNumber`/`neighborhood`/`complement`/`city`/`state`/`zip`), `WalletMethod.pixKey`, `ReimbursementRequest.pixKey`, `User.cpf`. Lista dos campos de cliente (menos document) em `CUSTOMER_PII_FIELDS`, reusada pelo backfill.
- **CPF com blind index**: como o ciphertext usa IV aleatório, `Customer.document` perdeu o `@unique`; a **unicidade e os lookups por CPF** vão por `Customer.documentHash` — um **HMAC determinístico** (`fieldCipher.blindIndex`) do CPF só-dígitos. O índice é **keyed no `AUTH_SECRET`** (não na chave de cifra), de propósito: assim o hash é o MESMO com a cifra ligada ou desligada, e nada quebra na transição. `findByDocuments`/login-por-CPF decifram e casam por dígitos (robusto mesmo antes do backfill); busca por CPF exige o CPF completo (11 díg. → match no hash).
- **Retrocompatível/sem downtime**: valor sem o prefixo `enc:v1:` = **plaintext legado** (passthrough na leitura); `encrypt` é **idempotente** (pula já-cifrado — re-run NUNCA duplo-cifra). Sem a chave, o cipher roda em **passthrough** (dado fica plaintext), mas o **`documentHash` é sempre populado** (independe da chave). O boot roda **`db:backfill:encrypt`** (idempotente) — obrigatório porque a migração deixa `documentHash` nulo nas linhas antigas e login-por-CPF depende dele. Ligar a cifra depois: setar `FIELD_ENCRYPTION_KEY` (o backfill do próximo boot cifra o resto). **Perder a chave após cifrar = boot falha alto** (não corrompe silenciosamente).
- **Fica em plaintext de propósito**: `name`/`email`/`phone` e `Customer.asaasCustomerId`. Dois motivos, e a decisão foi **consciente** (2026-08-30): (1) técnico — name/email/phone são chaves de **busca/login/unicidade** (cifrar quebraria a busca parcial por nome e exigiria blind indexes + reescrever a listagem como scan em memória); asaasCustomerId é um id opaco do provedor (`cus_…`), não PII, e é `@unique`. (2) de risco — o dono classificou name/email/phone como **baixa sensibilidade / descobríveis** ("público o suficiente"), então o custo de cifrar não se justifica. Reavaliar só se virar requisito (LGPD/cliente). Se um dia cifrar: email→`emailHash` (blind index, como o CPF), phone→cifra simples, name→cifra + `list()` scan+filtro em memória.

## Por vir (roadmap)

**Integrações restantes:**
- **Integração bancária — DEFERIDA** (decisão 2026-08-30). Bancos da operação (**C6 empresas + Inter empresas**) ficam **manuais por ora**; cobrança/reembolso seguem **100% Asaas** (reembolso pix já sai pelo Asaas via `createTransfer`). Reavaliar depois, sem retrabalho (tudo atrás de port):
  - **Inter API** ([docs](https://developers.inter.co/docs/category/introdução)) — candidato a **executar o pix de reembolso** (pix do Inter é grátis; tarifa do Asaas some). Trocar o executor = trocar o adapter do port de transferência.
  - **Agregação (Pluggy/Open Finance)** ([docs](https://docs.pluggy.ai/docs/quick-pluggy-introduction)) — só se a **visão consolidada do C6** valer o custo (C6 **não tem API própria** usável; Pluggy é o único jeito de ler o C6). Usar **só leitura** (saldo/extrato num `BankReadPort`); pix pago do Pluggy NÃO. C6 a checar.
- **Clicksign send-for-signature** (contrato já é gerado; falta enviar → o webhook já recebe e o `Contract` tem os campos de assinatura).
- **Brevo** (e-mail/notificações — ex.: lembretes de vistoria/cobrança).
- Categorizar NF por caução/aluguel exigiria tabela local (deferido — hoje o read-through mostra tudo do cliente).

Fora integrações:
- **Perfis de permissão** generalizados (hoje só a regra de usuários + portal acima).
- Categorias de documento gerenciáveis via UI; reset de senha por admin (sem exigir a atual).
- Evoluções do painel/simulador (cenários otimista/realista/pessimista, ponto de equilíbrio por moto, salvar cenários) e do portal (edição de documento pelo cliente; hoje é excluir+reenviar).

## Como rodar

Um `docker-compose.yml`, dois modos (o serviço `db` sobe junto):
```bash
cp .env.example .env               # AUTH_SECRET; STORAGE_DRIVER=s3 + S3_* p/ bucket
docker compose up dev              # DEV: hot reload (bind-mount + next dev, migra/gera/seeda)
docker compose up production       # PROD: build cheia (paridade com Railway)
docker compose down                # derruba tudo (simétrico)
```
- `-d` p/ background; `--build` na 1ª vez de cada modo (ou ao mudar deps / rodar prod após editar). **Sempre nomeie o modo** — `up` sem argumento tentaria subir os dois apps (conflito na :3000). DB local em `:5433`. Login: `admin@pistalivre.dev` / `admin123`.
- Migrations (sem `migrate dev`, interativo): `prisma migrate diff ... --script` (ver gotcha) + `npm run db:deploy`.
- Dentro do container: `docker compose exec dev sh -c "npx tsc --noEmit"`, `... npx next lint --dir src`, `... npm run db:seed`.

## Deploy (Railway)

Roda o container do `Dockerfile` como serviço persistente (Socket.io no processo). `DATABASE_URL` vem do plugin Postgres. Setar `STORAGE_DRIVER=s3` + `S3_*`, `AUTH_SECRET`, e (quando integrar) tokens de Asaas/Clicksign nas env vars. Segredos **nunca** commitados. A imagem instala **Chromium + fontes** (PDF de contrato) → ~+300MB. O boot roda `db:deploy && db:seed:config && start` — ou seja, **a config (categorias de documento, template de contrato, requisitos e política de vistoria) É seedada em prod** (idempotente). Só os **veículos de exemplo/admin** (`db:seed`) ficam de fora.

## Docs de integração

- Asaas (pagamentos): https://docs.asaas.com/reference/comece-por-aqui
- Banco Inter (API direta — candidata a pix de reembolso; integração deferida): https://developers.inter.co/docs/category/introdução
- Pluggy (agregação Open Finance — leitura de C6/Inter; deferido): https://docs.pluggy.ai/docs/quick-pluggy-introduction
- Clicksign (assinatura): https://developers.clicksign.com/reference/comece-agora
- Brevo (e-mail): https://developers.brevo.com/
- Brand: `docs/brand-tokens.md`
- Contratos: `docs/contracts/` (README + template base + variantes de caução)

## Ambiente local (nota)

Neste WSL, `node`/`npm`/`npx` são funções nvm que travam em shell não-interativo. Use os binários por caminho absoluto: `/home/ojhon/.nvm/versions/node/v22.15.1/bin/{node,npm,npx}` (Node 22).
