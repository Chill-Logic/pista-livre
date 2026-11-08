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
6. Não remover as páginas Next antigas até o dono validar.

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

## Próximos (ordem combinada com o front)

0. ~~Pedido do front: CRM, Usuários/Empresa, Planos (leitura)~~ — entregue (pista-livre-34).
0b. Front sem pedido de leitura em aberto (2026-11-07): tudo o que estava na fila dele já tem endpoint.
1. Mais escritas (criar/editar veículo, cliente, locação…) — só as que NÃO mexem em dinheiro; as de
   cobrança/baixa/pix esperam o dono.

Contrato completo: `docs/api-v1.md` (manter atualizado a cada endpoint).

## Decisões pendentes (para o dono)

- ~~Login de cliente para validar o portal~~ **Resolvido pelo dono (2026-11-07)**: cliente de teste
  `cliente.teste@pistalivre.dev` / `teste123` ("Cliente Teste Portal", `isTest`, NÃO está no Asaas). Ainda
  sem locação — o portal dele aparece vazio até alguém criar uma locação de teste.
- **Dados de DEMONSTRAÇÃO para validar o webapp** (pedido do front, 2026-11-07): o dev não tem cliente com
  senha, nem vistoria, dívida ou fornecedor, e o front valida essas telas com respostas simuladas. Proposta,
  NÃO executada: um script `db:seed:demo` só para dev (nunca no boot), idempotente e apagável, com um cliente
  `isTest` + `excludeFromMetrics` (senha conhecida, ex.: CPF de teste válido), uma locação ligada a um
  veículo de demonstração, uma vistoria, uma manutenção, um fornecedor e uma dívida. Ressalva: hoje só
  `Customer` e `Lead`/`CampaignLink` têm marca de teste — veículo, fornecedor e dívida de demonstração
  entrariam na projeção, no painel e no "Débitos da empresa" do dev, a menos que se crie uma marca para eles
  (migration) ou que o script tenha um `db:seed:demo:clean`. Mexe em dado de cliente e em números do
  Financeiro, então fica para o dono decidir.

- **Reembolso "Marcar como pago" (por fora)**: proposta enviada à pista-livre-5d, que vai perguntar ao dono.
  O status PAID e o `transferId` nullable já existem, e o comprovante vai em Document REIMBURSEMENT. A data e o
  valor pagos pedem uma migration ADITIVA (`paidAt DATE?`, `paidAmount Decimal?`). Fluxo PENDING → PAID |
  REJECTED; APPROVED/FAILED ficam só para o legado de transferência. NÃO implementado até o "ok".
- **Revogação de token**: o Bearer vale 30 dias e não cai ao trocar a senha (o cookie do Auth.js também
  não). Excluir a conta derruba na hora. Revogar na troca de senha exige guardar uma versão de senha no
  usuário/cliente (migration) — mexe em dado de cliente, então ficou para ele decidir.

- Escritas que movem dinheiro (emitir/editar/excluir cobrança, dar baixa, pix, NF) via API v1: não feitas.
- Escritas do Financeiro que NÃO movem dinheiro mas mudam números do contador — nota do extrato e a marca
  "transferência interna" (tira o lançamento dos totais) — também ficaram de fora até ele decidir.
- **Valor da mesma cobrança diverge entre gestão e portal** (anterior a esta branch): a caução vencida de
  LOC-DEBAWQZO sai R$ 730,16 em `/rentals/:id/charges` (`paymentAmounts` da linha local, multa 10% + juros)
  e R$ 650 em `/me/charges` (`asaasChargeAmounts` do read-through do Asaas, que no portal não traz a
  config de multa). As telas Next fazem o mesmo. Qual é o "devido hoje" que o cliente deve ver?

## Notas de implementação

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

- No dev local as credenciais S3 estão quebradas (`SignatureDoesNotMatch`) — qualquer arquivo dá 500,
  pelo cookie ou pelo Bearer. Não é desta branch.
- No dev, PLA1012 tem locação ativa com `status=AVAILABLE` (dado antigo) — motivo da regra "alugado =
  locação ativa".
- **Caminhos de sucesso ainda não exercitados no dev** (só validação/erros foram testados): criar/editar
  cliente (faz upsert no Asaas — criaria cliente lá), recusar reembolso (o único pendente é dado real),
  upload de documento (S3 quebrado) e envio do questionário (a sessão ficaria órfã). Testar quando houver
  sandbox do Asaas/S3 de dev ou registro descartável próprio.
