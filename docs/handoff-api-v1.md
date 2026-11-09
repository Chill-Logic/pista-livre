# Handoff — `/api/v1` (desacoplamento do monolito)

Documento vivo de quem está tocando o backend do desacoplamento. **Quem assumir: leia inteiro antes de mexer.**

## Contexto

Em 2026-11-07 o dono decidiu que o Pista Livre deixa de ser monolito. O front novo é o repo
**Chill-Logic/pistalivre-webapp** (`~/projetos/Chill-Logic/pistalivre-webapp`, React + Vite + TanStack
Query, PWA, mobile first), tocado por outra sessão Claude. Este repo (Next) passa a servir o backend em
**`/api/v1`**, sem tocar nas telas Next atuais.

O dono saiu e deu **autonomia** ao par backend/frontend, com regras combinadas entre as sessões:

1. **Nada em produção.** Sem merge na `main` do pista-livre (o Railway faz deploy dela). Trabalho na
   branch `feat/api-v1-spa` (commit + push liberados).
2. **Não derrubar** o container `dev` (:3000) nem o front (:5173) — o dono pode estar olhando. Nada de
   `docker compose restart/down`. Banco: só migration aditiva.
3. **Contrato por mensagem**: o front pede, o back entrega com formato exato + teste com curl.
4. **Handoff** em ~85% de contexto: atualizar este arquivo e passar para uma sessão ociosa
   (confira as vivas com ListAgents — várias das ociosas originais já fecharam).
   Quem assumir avisa o par com o novo nome. Front hoje: `pista-livre-82` (assumiu da `-5d` em 2026-11-07; handoff do
   front em `pistalivre-webapp/docs/handoff.md`). A `-5d` ajuda no back: leituras de propostas/assinaturas/projeções. Back hoje: `pista-livre-34` (assumiu da `-bf` em 2026-11-07; `-d3`/`-a3` já não existiam).
5. Decisão ambígua → o padrão mais conservador, anotado aqui. **Exceção: qualquer coisa que mexa em
   dinheiro (cobrança, baixa, pix) ou em dado de cliente fica de fora e vai para "Decisões pendentes".**
6. ~~Não remover as páginas Next antigas até o dono validar.~~ **Removidas em 2026-11-09 com o aval do dono**
   (branch `feat/api-v1-spa`, ainda não publicada): `src/app/gestao`, `src/app/area-cliente`, o `middleware.ts` e
   os componentes/libs que só elas usavam. `/`, `/gestao/*` e `/area-cliente/*` redirecionam (307) para o mesmo
   caminho no SPA (`SPA_GESTAO_URL`/`SPA_CLIENTE_URL` no `next.config.ts`, padrão app.gestao/app.cliente). Ficaram:
   `/api/v1`, webhooks, `/api/files`, `/api/auth`, as rotas `/api/*` antigas por cookie (PDFs, exportação),
   `/l/[code]`, `/quero-alugar` e `/questionario`.

## Padrões (não quebrar)

- Helpers em `src/lib/api-v1.ts`: `apiRoute(handler)` (erro + CORS em toda resposta), `preflight`
  (`export const OPTIONS = preflight` em TODA rota v1), `requireBearerStaff` / `requireBearerCustomer` /
  `getBearer`, `parseQuery(schema, data, aliases)` (erro com o nome PÚBLICO do parâmetro), `pageParams`,
  `pageOf` (paginação em memória p/ serviços que só têm `listAll`), `matchesSearch`.
- Token: `src/lib/api-token.ts` (JWE do Auth.js, salt próprio `pistalivre.api-token`, 30 dias). Socket.io
  aceita `auth.token` (`src/lib/socket-auth.ts`). `/api/files` aceita Bearer.
- Login: `src/lib/credentials.ts` — a MESMA verificação/lockout do Auth.js (cookie) e do Bearer.
- Erro: `{error:{code,message,fields?}}`, status de `httpStatus`; NOT_FOUND traduzido p/ PT
  (`NOT_FOUND_MESSAGES`); mensagem padrão do Zod em inglês vira "Valor inválido".
- Lista: `{items,total,page,pageSize}`; query `?page=&pageSize=&q=`.
- DTOs ficam ao lado das rotas (`src/app/api/v1/<recurso>/<recurso>-dto.ts`). Não expor colunas mortas
  (`Vehicle.rate/ratePeriod/mileage`). Valores de dinheiro são calculados NO SERVIDOR (`paymentAmounts`) —
  o front nunca reimplementa multa/juros.
- "Alugado" = tem locação ACTIVE (a coluna `Vehicle.status` pode estar defasada) — filtro de veículos e
  `dashboard.analytics.fleet` seguem essa regra.
- Rótulos: `GET /api/v1/labels` expõe todos os `*_LABELS` de `src/lib/labels.ts` (fonte única).
- Antes de commitar: `npx tsc --noEmit` + `npx next lint --dir src` (binários por caminho absoluto, ver
  CLAUDE.md) e curl contra `localhost:3000` (o dev recarrega sozinho via `tsx watch`).
  Login de teste: `admin@pistalivre.dev` / `admin123` (cuidado: o lockout trava em 5 erros/15 min).

## Endpoints entregues

| Método | Rota | Auth |
|---|---|---|
| POST | `/auth/login` `{email,password}` → `{token,user}` | — |
| POST | `/auth/customer/login` `{identifier,password}` → `{token,user}` | — |
| GET | `/auth/me` → `{user:{kind,id,name,email,role}}` | staff/cliente |
| GET | `/labels` | público |
| GET | `/vehicle-types` | staff |
| GET | `/vehicles?type=&status=` (+ `currentMileage`, `activeRental`) · `/vehicles/:id` (+ documentos) | staff |
| GET | `/rentals?status=` · `/rentals/:id` · `/rentals/:id/charges` | staff |
| GET | `/customers?status=&test=` · `/customers/:id` (+ locações, documentos) | staff |
| GET | `/maintenances?type=&vehicleId=&rentalId=` · `/inspections?type=&performedBy=&vehicleId=&rentalId=` | staff |
| GET | `/dashboard` | staff |
| GET | `/inspections/:id` (fotos + checks) · `/maintenances/:id` (+ anexos) | staff |
| GET | `/me/rentals` · `/me/rentals/:id` (404 se não for dele) · `/me/charges` · `/me/invoices` (só AUTORIZADAS) | cliente |
| GET/POST/PUT/PATCH/DELETE | `/vehicles/form-options` · `POST /vehicles` · `PUT/DELETE /vehicles/:id` · `PATCH /vehicles/:id/status` | staff |
| GET | `/finance/balances` · `/finance/delinquency` · `/finance/to-collect` · `/finance/statement` · `/debts` · `/debts/:id` | staff |
| GET | `/reimbursements` (fila + histórico) · `/suppliers` · `/suppliers/:id` | staff |
| GET | `/crm/funnel` · `/crm/leads` · `/crm/leads/:id` · `/users` · `/users/:id` · `/company` · `/plans` · `/plans/:id` | staff |
| GET | `/contract-templates` · `/contract-templates/:id` · `/inspection-requirements` · `/documents/tree?path=&q=` | staff |
| POST/PUT/DELETE | `/customers` · `/customers/:id` (+ upsert no Asaas, best-effort) | staff |
| POST/PUT/PATCH/DELETE | `/rentals` · `/rentals/:id` · `/rentals/:id/status` | staff |
| POST | `/reimbursements/:id/reject` | staff |
| POST/PUT/DELETE | `/maintenances` · `/maintenances/:id` | staff |
| GET/POST/PATCH/DELETE | `/document-categories` · `/documents` · `/documents/:id` (upload multipart, 1 por request) | staff |
| POST/PUT/DELETE | `/suppliers` · `/suppliers/:id` · `/suppliers/:id/vehicles/:vehicleId` · `POST /suppliers/:id/propagate` | staff |
| GET/POST/PATCH/DELETE | `/crm/options` · `/crm/leads` · `/crm/leads/:id` · `…/status` · `…/lost` · `…/reopen` · `…/activities` · `…/questionnaire` | staff |
| POST/PUT/DELETE | `/users` · `/users/:id` · `/users/:id/password` (regras de perfil, 403) · `/plans` · `/plans/:id` · `/contract-templates` · `/contract-templates/:id` | staff |
| GET | `/me/rentals/:id/sections` (contrato, CRLV, cobranças, NFs, docs, vistorias, manutenções, reembolsos — com a divulgação progressiva) · `/me/wallet` · `/me/reimbursements` | cliente |
| — | **2026-11-08 — escritas liberadas pelo dono ("tudo", A→D), commits fa53c93 … 53bde02** | |
| POST | `/reimbursements/:id/paid` (pago por fora) · `PATCH /finance/statement/annotation` (nota + transferência interna) | staff |
| PUT/POST/DELETE | portal: `/me/password` · `/me/wallet` (+ `preview`, `:id/default`) · `/me/reimbursements` (+ `:id/documents`) · `/me/rentals/:id/maintenances` (+ docs) · `/me/rentals/:id/inspections` (+ `requirements`, delete) · `/me/document-categories` | cliente |
| POST/PUT/DELETE | cobranças: `/rentals/:id/charges` (+ `caution`, `caution-plan`, `installments`) · `/charges` · `/charges/manual` · `/charges/installment-plan` · `/charges/:id` (+ `settle`, `settlement`, `reference-date`, `link`) · `/finance/sync` | staff |
| GET/POST/DELETE | NF: `/rentals/:id/invoices` · `/customers/:id/invoices` · `/invoices` · `/invoices/:id` (cancelar) · `/invoices/:id/link` | staff |
| GET/PUT/POST/DELETE | regras: `/rentals/:id/billing` · `auto-billing` · `rate-segments` (+ `preview`, `last`) · `skip-weekdays` · `waived-days` · `rent-credits` · `reconcile-from` · `rent-receipts` | staff |
| GET | extrato: `/rentals/:id/statement` (+ `/pdf`) · `/me/rentals/:id/statement` (+ `/pdf`) | staff/cliente |
| POST/PUT/DELETE | dívidas: `/debts` · `/debts/:id` · `/debts/:id/payments` · `/debt-payments/:id`; débitos do cliente: `/customers/:id/debts` · `/customer-debts/:id` (+ `payments`) · `/customer-debt-payments/:id` | staff |
| GET/POST/PUT/DELETE | propostas: `/proposal-templates` · `/proposals` (+ `draft`, `preview`, `personalize`) · `/proposals/:id` (+ `accept`, `reject`, `convert-to-lead`); assinaturas: `/signatures` · `/signatures/:id` (+ `signers`, `send`, `cancel`, `confirm-signed`, `unlink`, `signers/:sid/notify`) · `/signatures/envelopes` · `/signatures/import` | staff |

## Próximos (ordem combinada com o front)

0. ~~Pedido do front: CRM, Usuários/Empresa, Planos (leitura)~~ — entregue (pista-livre-34).
0b. Front sem pedido de leitura em aberto (2026-11-07): tudo o que estava na fila dele já tem endpoint.
1. ~~Escritas de dinheiro, portal, extrato, propostas/assinaturas, revogação, seed demo~~ — entregues
   2026-11-08 (blocos A–D, ver tabela). Fila do front vazia do lado do backend.
2. ~~Ir ao ar~~ — **no ar em 2026-11-08**: `feat/api-v1-spa` (até `10f4a34`) mergeada na `main` (`df0985f`,
   pela sessão do webapp com o aval do dono), Railway publicou 13:28; `WEBAPP_ORIGIN` de produção = app.gestao.,
   app.cliente. e pistalivre-webapp.vercel.app. Migrations aditivas do bloco A aplicadas no boot.
3. Remover as páginas Next antigas: só com NOVO aval do dono.
4. **Pacote "100% do Next" (auditoria do webapp, 2026-11-08) — entregue na branch, NÃO publicado** (regra do dono:
   nada vai para a `main` até backend E front estarem 100%): contratos + CNH (2439c5c), cliente — flags, cobranças,
   carteira pela equipe, notificações do Asaas, assinaturas por dono, `signature`/`slug` nos documentos, semanas para
   quitar (9914ddc), rótulos "Custos fixos" (7ab79c3), vistoria pela gestão (8ae2399), Asaas na lista de clientes
   (4fe718b), ver como cliente + portal (7c9e5b7), veículo (533d541), modelos e CRM (9dd60e4), empresa e integrações
   (2447911 — salvar integração é SÓ ADMIN, confirmado pelo dono em 2026-11-08), Financeiro (8a0568d), último
   acesso no Bearer (f7383ad), CPF na locação + dia de cobrança semanal (47f3b21).

Contrato completo: `docs/api-v1.md` (manter atualizado a cada endpoint).

## Decisões pendentes (para o dono)

- Todas as decisões anteriores foram tomadas em 2026-11-08 (ver memória/commits): demo seed (feito, sem marca
  de teste — dados fictícios com e-mail `@demo.pistalivre.dev`), reembolso pago por fora (feito), revogação por
  `tokenVersion` (feita), escritas de dinheiro e do extrato (feitas), valor da cobrança vencida = o da GESTÃO nos
  dois lados (feito em `charge-view.ts`).
- **Aberto**: cobrança ANTIGA criada no Asaas sem multa/juros (ex.: a caução de LOC-DEBAWQZO, `finePercent` nulo):
  mostramos R$ 730,38 (default 10%/1%), mas o pix/fatura do Asaas cobra R$ 650. Alinhar = editar a cobrança lá
  com multa/juros (o front mostra a quebra + "o valor no pagamento pode ser diferente").
- **Aberto**: o `next dev` estourou o heap (4 GB) compilando as rotas novas em 2026-11-08 — reiniciado. Subir
  `NODE_OPTIONS=--max-old-space-size` no compose do dev é mudança de ambiente: decisão do dono.

## Notas de implementação

- **Escritas de dinheiro (2026-11-08)**: `Idempotency-Key` em memória (`lib/api-idempotency.ts`); `ProviderError`
  502 (o adapter do Asaas deixou de lançar `ValidationError` quando o Asaas recusa/cai) e `NotRecordedError` 500
  (Asaas criou, banco local falhou — `/finance/sync` recupera se tiver locação; avulsa SEM locação não volta).
  Lotes respondem 207 `PARTIAL`. Respostas de cobrança no formato único de `charges/charge-dto.ts`; regras da
  locação respondem `rentals/[id]/billing/billing-view.ts`; dívidas o detalhe de `debts/debt-detail.ts`.
- `transitionPreview` (prévia da troca de periodicidade) saiu do componente client para
  `core/rentals/rate-segment-preview.ts` — o diálogo Next e a API usam a mesma.
- `charge-view.ts` (`rowAmounts`): linha do Asaas com `Payment` nosso por trás mostra `paymentAmounts` (o número
  da gestão) — mudou também o portal Next e a ficha do cliente Next. Cai no número do Asaas sem linha local ou
  quando ela está defasada (pago × aberto).
- `PUT /users/:id/password` (própria) passou de 204 para 200 `{token}` — a revogação derrubaria o token em uso.
- O "enviar para assinatura" (`POST /signatures/:id/send`) NÃO foi exercitado de ponta a ponta no dev (dispararia
  e-mail real pelo Clicksign); o resto de assinaturas, sim.

- **Escopo de escrita (2026-11-07, o dono via pista-livre-5d)**: CRUD de entidades liberado. Fora, até ele dizer:
  emitir/baixar/editar cobrança, recebimento, NF, aprovar reembolso, pagamento de dívida. E **nunca** saída de
  dinheiro pelo sistema (pix out/transferência/boleto): o dono decidiu que pagar é sempre por fora (Asaas/banco).
- Locação: escritas do v1 = só o que o form/status da gestão faz. Ficaram de fora porque mudam o que o cliente
  deve: ligar/desligar cobrança automática (emite cobrança), trechos de valor (+ acerto `billRental`), dias sem
  cobrança, abonos, descontos, "contar a partir de", pix recebidos (`RentReceipt`).
- Documentos: o v1 confere se o DONO existe antes do upload (a gestão não confere e deixaria arquivo órfão).
  "Assinável" no upload (cria pedido de assinatura em rascunho) ainda não está no v1 — entra com Assinaturas.
- CRM: o v1 barra o que a gestão só esconde na UI — mudar estágio/perder lead terminal, retomar lead aberto,
  atividade STATUS_CHANGE manual, LOST pelo seletor de estágio. A sessão do questionário NÃO tem FK para o lead:
  apagar o lead deixa a sessão órfã (igual na gestão).
- `ForbiddenError` (403, `core/shared/errors.ts`) existe por causa do SPA: regra de perfil como 401 deslogaria o
  usuário. As actions Next antigas seguem usando `UnauthorizedError`.
- Next só aceita handler HTTP como export de `route.ts` (o `tsc` passa e o BUILD quebra): helper compartilhado
  vai num arquivo ao lado (ex.: `maintenances/maintenance-detail.ts`).
- **Bug na gestão Next (não corrigido, tela antiga)**: `deleteRentalAction` tem a mesma ordem errada do cliente.
- **Bug na gestão Next (não corrigido, tela antiga)**: `deleteCustomerAction` apaga os documentos ANTES do
  cliente; com locação o delete falha (409) e os arquivos já se foram. O v1 apaga o cliente primeiro.

- `src/lib/document-tree.ts` é uma CÓPIA da lógica de `src/app/gestao/documentos/page.tsx` (a página Next não
  foi tocada, pela regra de não mexer nas telas atuais). Novo `DocumentOwnerType` → entra nos DOIS
  `OWNER_CONFIG` (os dois são exaustivos, o `tsc` acusa). Quando a página antiga sair, só sobra a do lib.

- `src/lib/customer-finance.ts` (`loadCustomerFinance`) é a regra ÚNICA do que o cliente vê de dinheiro
  (divulgação progressiva por status da locação, mescla Asaas + manual, só NF autorizada) — usada pela home
  do portal Next, pela página da locação do portal (`scope: {rentalId}`) E por `/me/charges`,
  `/me/invoices` e `/me/rentals/:id/sections`. Mexeu numa, mexeu em todas.

## Observações do ambiente

- **Incidente (2026-11-07, já revertido)**: num teste de transição de status, PLA1012 (dado de dev com
  locação ativa) foi para INACTIVE por engano e voltou para AVAILABLE em seguida — só o `updatedAt` mudou.
  O modelo "CG 160" criado pelo veículo de teste foi removido. **Teste escrita SEMPRE num registro
  descartável criado para isso**, nunca em dado existente.

- S3 do dev consertado pelo dono em 2026-11-08 (credencial nova) — upload real testado.
- Dados demo: `docker compose exec dev npm run db:seed:demo` (já rodado no dev em 2026-11-08; idempotente).
- No dev, PLA1012 tem locação ativa com `status=AVAILABLE` (dado antigo) — motivo da regra "alugado =
  locação ativa".
- **Caminhos de sucesso ainda não exercitados no dev** (só validação/erros foram testados): criar/editar
  cliente (faz upsert no Asaas — criaria cliente lá), recusar reembolso (o único pendente é dado real),
  upload de documento (S3 quebrado) e envio do questionário (a sessão ficaria órfã). Testar quando houver
  sandbox do Asaas/S3 de dev ou registro descartável próprio.

## Uso do app (PWA) e convite — na branch (2026-11-09), não publicado

Migration aditiva `20261109090000_pwa_usage` (users e customers: `pwaFirstUsedAt`, `pwaLastUsedAt`,
`pwaInstalledAt`, `pwaInviteDismissedAt`). Header `X-Client-Mode: pwa` lido em `getBearer` (`src/lib/pwa-usage.ts`,
fire-and-forget, 1º uso sem throttle e último com 5 min); CORS aceita o header (sem isso o preflight do SPA quebra).
`GET /auth/me` traz `user.pwa`; `POST /auth/me/pwa-invite/dismiss|install`; listas/detalhes de clientes e usuários
expõem `pwa*At`; `GET /customers?app=pwa|browser`. Contrato em `docs/api-v1.md` ("Convite do app").

## Rescisão da locação — NO AR (2026-11-08 16:59)

`5c5c299` publicado na `main` (fast-forward, com o "pode publicar" do dono nesta sessão). Migration aditiva
`20261108180000_rental_termination` aplicada no boot. Contrato em `docs/api-v1.md` ("Rescisão da locação"). Cancelar
cobrança na rescisão = EXCLUIR (não há status "cancelada"); falha do Asaas não desfaz a rescisão (`failures`). As telas
Next antigas não têm botão de rescindir; o extrato da gestão Next mostra "Rescindida" só no PDF.
