# API v1 — contrato

JSON consumido pelo webapp separado (**Chill-Logic/pistalivre-webapp**). Base: `<origem do backend>/api/v1`.
Estado de implementação e regras de trabalho: `docs/handoff-api-v1.md`.

## Convenções

- **Auth**: `Authorization: Bearer <token>`. O token é opaco (JWE do Auth.js, salt próprio), vale 30 dias;
  não dá para decodificar no cliente — use `GET /auth/me`. Sem cookie. Token de cliente em rota de staff (e
  vice-versa) → 401. Conta excluída perde o acesso na hora (a identidade é relida a cada request).
  Toda chamada autenticada atualiza o "último acesso" (`lastLoginAt`) do usuário/cliente, no máximo 1×/5 min.
- **App instalado (PWA)**: o SPA manda `X-Client-Mode: pwa` quando roda como app instalado e `browser` no
  navegador (case-insensitive; ausente = browser). Com `pwa`, a chamada autenticada grava `pwaFirstUsedAt` (na 1ª
  vez, sem throttle) e `pwaLastUsedAt` (no máximo 1×/5 min), em usuário e cliente. Ver "Convite do app".
- **CORS**: só as origens de `WEBAPP_ORIGIN` (lista separada por vírgula). Preflight `OPTIONS` → 204.
  Cabeçalhos aceitos: `Authorization`, `Content-Type`, `Idempotency-Key`, `X-Client-Mode`.
- **Erro**: `{ "error": { "code", "message", "fields"? } }`, status HTTP do erro de domínio. Mensagens em
  PT. `fields` = `{ <parâmetro público>: <mensagem> }` (ex.: `fields.status`, `fields.q`).
  Códigos: `UNAUTHORIZED` 401 (sem login/token inválido — deslogue) · `FORBIDDEN` 403 (logado, mas sem permissão — NÃO deslogue) · `BAD_REQUEST` 400 (corpo que não é JSON válido; corpo vazio vale `{}`) · `NOT_FOUND` 404 · `CONFLICT` 409 · `VALIDATION_ERROR` 422 · `INTERNAL_ERROR` 500.
  Escritas de dinheiro: `PROVIDER_ERROR` **502** (o Asaas recusou ou está fora — a mensagem é a DELE; nada foi
  gravado, pode repetir) · `NOT_RECORDED` **500** (o Asaas criou, o nosso banco falhou — "Sincronizar do Asaas"
  traz de volta; NÃO repita) · `DUPLICATE_RENT` 409 · `PARTIAL` 207 (lote com parte criada). Em lotes os
  `fields` vêm por linha: `items.<i>.<campo>`.
- **Idempotency-Key** (header, 8–128 caracteres `[A-Za-z0-9_-]`, um UUID por envio) nas escritas que criam
  cobrança, baixa, NF ou pagamento (marcadas **IK**): mesmo usuário + mesma rota + mesma chave em 24h devolve a
  MESMA resposta sem reexecutar (header `Idempotency-Replayed: true`); a 2ª chamada simultânea espera a 1ª.
  Só ficam guardados sucesso e `NOT_RECORDED`; outro erro não fica, então corrigir e reenviar com a mesma chave
  funciona. Em memória do processo (um restart do servidor esquece).
- **Lista**: `{ items, total, page, pageSize }`; query `?page=&pageSize=&q=` (pageSize ≤ 100, padrão 20).
  Listas curtas e não paginadas devolvem só `{ items }`.
- **Datas**: ISO. Datas de calendário (início/fim de locação, `dueDate`, `paidAt`, `referenceDate`,
  `performedAt`, nascimento, CNH, `effectiveDate`) vêm como meia-noite UTC → **formatar em UTC**.
  Timestamps (`createdAt`, `updatedAt`, `lastLoginAt`, `reviewedAt`, `validatedAt`) → America/Sao_Paulo.
- **Dinheiro**: número em reais. Valores derivados (multa/juros até hoje, falta de pagamento parcial) vêm
  prontos em `amounts` — o cliente da API não recalcula.
- **Rótulos**: códigos em inglês; rótulos PT em `GET /labels`.
- **Documento** (formato único): `{ id, category: { id, name, slug } | null, fileName, contentType, size, url, createdAt }`.
  Nas leituras de STAFF (detalhe de cliente, locação, veículo, empresa, vistoria, manutenção, fornecedor, lead,
  dívida e a árvore de documentos) cada documento traz também `signature: { requestId, status } | null` — o pedido
  de assinatura mais recente daquele PDF. O portal não recebe.
  `url` é relativa à RAIZ do servidor (`/api/files/...`) e exige o Bearer → baixe com `fetch` + blob
  (`?dl=1&name=<arquivo>` força download).
- **Tempo real**: Socket.io em `/socket.io`, `io(origem, { auth: { token } })`. Staff entra na sala `staff`;
  cliente, em `customer:<id>`.

## Autenticação

| | |
|---|---|
| `POST /auth/login` `{ email, password }` | `{ token, user: { kind: "user", id, name, email, role } }` |
| `POST /auth/customer/login` `{ identifier (e-mail ou CPF), password }` | `{ token, user: { kind: "customer", id, name, email, role: "CUSTOMER" } }` |
| `GET /auth/me` | `{ user: { kind, id, name, email, role, pwa } }`; equipe (`kind: "user"`) também `roleLabel` e `can: { manageUsers, manageAi, viewAiUsage, manageIntegrations, manageNotifications, manageAsaasTemplates }` (calculado no servidor, `staffCapabilities`) |
| `POST /auth/me/pwa-invite/dismiss` (sem corpo) | `pwa` — "Agora não": grava `inviteDismissedAt = agora` |
| `POST /auth/me/pwa-invite/install` (sem corpo) | `pwa` — clicou em "Instalar": grava `installedAt` (o 1º clique vale) |

**Convite do app**: `pwa = { firstUsedAt, lastUsedAt, installedAt, inviteDismissedAt }` (ISO | null), staff e
cliente. `firstUsedAt`/`lastUsedAt` vêm do header `X-Client-Mode: pwa` (acima). Quem tem `firstUsedAt` ou
`installedAt` já tem o app: não convidar. Quando reconvidar quem dispensou é decisão do SPA.

Lockout compartilhado com os logins das páginas Next: 5 erros por identificador → 15 min (a resposta segue
401 genérico).

**Revogação**: o token carrega a `tokenVersion` do usuário/cliente. Trocar a senha (pelo v1 OU pelas páginas Next)
incrementa a versão e todo token anterior passa a dar **401**. Quem trocou a própria senha recebe um token novo na
resposta (`PUT /users/:id/password`, `PUT /me/password`) — substitua o guardado. Tokens emitidos antes da revogação
existir contam como versão 0 e seguem válidos até a primeira troca. O Socket.io ainda não confere a versão (só
recebe eventos; cai na expiração do token).

## Público

- `GET /labels` → `{ RENTAL_STATUS_LABELS: { ACTIVE: "Ativa", … }, … }` (todos os mapas de `src/lib/labels.ts`).

## Gestão (Bearer de staff)

- `GET /vehicle-types` → `[{ id, name, slug }]`
- `GET /vehicles?q=&type=<slug>&status=` → item `{ id, plate, type{id,name,slug}, brand{id,name},
  model{id,name}, year, category{id,name,slug}, color, chassis, renavam, status, createdAt, updatedAt,
  currentMileage, activeRental{ id, code, customer{id,name} } | null }`.
  `status=RENTED` = tem locação ativa; `AVAILABLE` = disponível e sem locação ativa.
- `GET /vehicles/:id` → item + `rate`, `ratePeriod` (p/ o form de edição) + `documents[]`
- `GET /vehicles/form-options` → `{ types[], categories[{id,name,slug,typeId}], brands[{id,name}],
  models[{id,name,brandId}], years[], readDocument }` (`readDocument`: a leitura do CRLV está disponível,
  integração de IA na Anthropic)
- `GET /categories` → `[{ id, name, slug, type{id,name,slug}, vehicleCount }]` (Frota › Categorias) ·
  `POST /categories` `{ vehicleTypeId, name }` → 201 (mesmo nome no tipo → 409 `fields.name`) ·
  `PATCH /categories/:id` `{ name }` (renomeia; os veículos ficam nela) · `DELETE /categories/:id` → 204
  (com veículos → 409). O `seed-config` (roda a cada deploy) só cria as categorias padrão num tipo sem
  nenhuma: não desfaz o que foi editado na tela. Os nomes devem ser a ESPÉCIE do CRLV (Passageiro, Carga…).
- `POST /vehicles/read-document` (multipart `file`: JPEG/PNG/WebP até 5 MB ou PDF até 10 MB do CRLV) →
  `{ fields{plate, renavam, chassis, color, catalogItemId, brand, model, year}, document{brandModel,
  manufactureYear, modelYear}, titleHolder ({kind:"company"} | {kind:"partner",partnerId,name} |
  {kind:"unknown",name,document} | null), review[plate|renavam|chassis|model|year] }`. Lê com o
  `claude-haiku-5-5` (effort low, saída estruturada), com a chave da integração; **não grava nada** (o
  form é pré-preenchido). Confere o formato da placa e os dígitos do Renavam e do chassi (o do chassi não
  é obrigatório no Brasil: só "confira"); o modelo vem do catálogo ativo. Uso gravado em `AiUsage`
  (`vehicle_document_read`, origem `VEHICLE_DOCUMENT`). 20 leituras / 10 min por pessoa. Provedor que não
  é Anthropic → 422 explicando.
- `POST /vehicles` `{ plate, brand, model, year, categoryId, color?, chassis, renavam, mileage? }` (sem
  tarifa desde 2026-11-10: o preço é da locação; `rate`/`ratePeriod` enviados são ignorados) → 201 + veículo (marca/modelo por NOME, find-or-create). Placa/chassi/renavam repetido →
  409 com `fields.plate|chassis|renavam`.
- `PUT /vehicles/:id` (mesmo corpo, substitui) · `PATCH /vehicles/:id/status` `{ status }` (transição
  ilegal → 422) · `DELETE /vehicles/:id` → 204 (apaga os documentos do veículo junto)
- `GET /rentals?q=&status=` → item `{ id, code, status, startDate, endDate, rate, ratePeriod,
  customer{id,name}, vehicle{id,plate,year,brand{name},model{name}} }` (q: código, cliente, placa)
- `GET /rentals/:id` → item + `source, notes, paymentMethod, paymentWeekday, billingChannel,
  autoBillingEnabled, rentBillingTiming, billingSkipWeekdays, caution{type,total,installmentValue,weekday,
  installments}|null, createdAt, updatedAt, documents[]` (Documento, `ownerType=RENTAL` — contratos inclusos; a gestão
  separa os de categoria "Contrato"/"Contrato assinado" numa seção própria). Anexar: `POST /documents` com
  `ownerType=RENTAL` + espécies em `GET /document-categories?ownerType=RENTAL`. Só `GET` traz `documents`; o `PUT` não.
- `POST /rentals` `{ customerId, vehicleId, startDate, endDate?, rate, ratePeriod, paymentMethod?, paymentWeekday?
  (0=Dom..6), cautionType? (FIXED|WEEKLY|INSTALLMENTS), cautionTotal?, cautionInstallmentValue?, cautionWeekday?,
  cautionInstallments? [{label, amount, dueDate, description?}], rentBillingTiming? (CYCLE_END padrão), notes?,
  status? (DRAFT padrão), source? (SYSTEM padrão | MANUAL = retroativa) }` → 201 + locação (formato do GET /:id).
  Cliente/veículo inexistente → 422 `fields.customerId|vehicleId`. **Nunca** liga cobrança automática nem emite
  cobrança (isso tem fluxo próprio, fora do v1 por ora).
- `PUT /rentals/:id` (mesmo corpo sem status/source; SUBSTITUI — campo omitido vira vazio, ex.: tirar a caução)
  → locação. Valor/periodicidade novos viram um trecho **a partir de hoje** (o histórico não é reescrito); nada é
  cobrado — salvo ao estender o fim de um contrato que JÁ acabou (1.99.0): com a automação ligada, os ciclos entre o
  fim antigo e hoje saem na hora (falha do gateway vira aviso `billing.failed`, a edição fica salva).
- `PATCH /rentals/:id/status` `{ status }` → locação. Transições do domínio: DRAFT/RESERVED/CONTRACT_PENDING/SIGNED
  → qualquer etapa seguinte, ACTIVE, CANCELLED ou WITHDRAWN; AWAITING_CAUTION → AWAITING_DELIVERY/ACTIVE/
  CANCELLED/WITHDRAWN; AWAITING_DELIVERY → ACTIVE/CANCELLED/WITHDRAWN; ACTIVE → RETURNED (encerrar) ou
  CANCELLED; RETURNED/CANCELLED/WITHDRAWN são finais. Ilegal → 422 `fields.status` com os rótulos em PT.
  **Veículo** (só locação SYSTEM; a retroativa MANUAL nunca mexe): ACTIVE → RENTED; RETURNED/CANCELLED/WITHDRAWN →
  AVAILABLE. ACTIVE também efetiva o cliente.
- `DELETE /rentals/:id` → 204 (+ documentos da locação). Com cobrança vinculada → 409. Não mexe no veículo (como a
  gestão) — encerre/cancele antes se ela estava ativa.
- `GET /rentals/:id/charges` → `{ items: [Cobrança] }`, Cobrança = `{ id, rentalId, customerId, purpose, label,
  method, status, channel, amount, dueDate, referenceDate, finePercent, interestPercent, surchargeFree, paidValue,
  paidAt, settledByReceipt, amounts{amount,principal,surcharge,shortfall,discount,isPaid}, situation (paid|partial|overdue|open, "hoje" em Brasília), sendPending, invoiceUrl,
  pix{encodedImage,payload,expirationDate}|null, attachments[], createdAt }`. **Toda escrita de cobrança responde
  neste formato.** `amounts.discount` (number, 0 quando não há): do que faltou numa cobrança de aluguel paga a menos,
  quanto um **desconto** da locação (`rentCredits`) cobriu — já descontado de `shortfall`. A regra é a do extrato
  "dia a dia": o desconto vale para a vigência de vencimento mais próxima da data dele, e cobre a cobrança daquela
  vigência. Ex.: R$ 400, pago R$ 350, desconto de R$ 50 na semana → `{amount:350, principal:400, shortfall:0,
  discount:50, isPaid:true}` (situação "pago", não "parcial"); o front mostra "R$ 50 de desconto".
- `POST /rentals/:id/charges` **IK** `{ purpose (CAUTION|RENT|FINE|DAMAGES|SETTLEMENT|CLAIM|OTHER), method (PIX|BOLETO),
  amount, dueDate, finePercent?, interestPercent?, referenceDate? (só RENT), description? (só OTHER), channel?
  (asaas padrão | manual = fora do Asaas, sem fatura/pix), confirmDuplicate? }` → 201 Cobrança. Descrição padrão
  (não editável) fora de OTHER; aluguel na diária sai sem multa/juros (regra da casa). RENT num dia que já tem →
  409 `DUPLICATE_RENT` — reenvie com `confirmDuplicate: true` ("Emitir mesmo assim"). 422 `fields.amount|dueDate|
  method|purpose|referenceDate|finePercent|interestPercent`. Asaas: valor mínimo R$ 5 (502 com a mensagem dele).
- `GET /charges/:paymentId` → Cobrança (status e pix frescos).
- `PUT /charges/:paymentId` `{ amount, dueDate }` → Cobrança. Nos dois lados (manual = só aqui). **Paga → 409**.
- `DELETE /charges/:paymentId` → 204, nos dois lados + comprovantes. Paga: só a **manual** sai (lançamento nosso);
  paga do Asaas → 409.
- `POST /charges/:paymentId/settle` **IK** `{ paidValue, paidAt, notifyCustomer? }` → Cobrança. "Dar baixa": no Asaas
  vira "recebida em dinheiro" (senão seguiria cobrando). `amount`/`dueDate` originais ficam — a diferença é
  atraso/falta (`amounts.shortfall`). Já paga → 409. Comprovante: `POST /documents` `ownerType=PAYMENT`.
- `PUT /charges/:paymentId/settlement` `{ paidValue, paidAt }` → Cobrança. "Corrigir recebimento": só **manual já
  paga** (a do Asaas tem a baixa lá → 409; não paga → 409).
- `PUT /charges/:paymentId/reference-date` `{ referenceDate: YYYY-MM-DD|null }` → Cobrança. "Referente a" (só RENT,
  senão 422); vale mesmo paga; igual ao vencimento vira null.
- `GET /rentals/:id/charges/caution-plan` → `{ items[{label, amount, dueDate, emitted, emitOn}] }` (`emitOn` = dia em que a caução automática emite; null = não emite): a caução que a config
  da locação implica (FIXED uma; WEEKLY no dia da semana; INSTALLMENTS entrada + saldos) — a prévia do diálogo.
  `emitted` = já há cobrança de caução nesse vencimento (a emissão pula). Vazio = sem caução configurada.
- `POST /rentals/:id/charges/caution` **IK** `{ method, finePercent?, interestPercent?, items?[{amount, dueDate,
  label?}] }` → 201 `{ created: [Cobrança], skipped[{index, dueDate}] }` (207 `PARTIAL` + `failed`). `items` = a
  prévia com as datas editadas; ausente = o plano. Parcela cujo vencimento já tem caução vai para `skipped`; todas
  → 409. Sem caução configurada e sem items → 409.
- `GET /charges/installment-plan?total=&count=&periodicity=WEEKLY|BIWEEKLY|MONTHLY&firstDueDate=` →
  `{ items[{label "Parcela 1/N", amount, dueDate}] }` — a divisão da gestão (a última leva os centavos; mensal mantém
  o dia, cortado no fim do mês). Nada é gravado.
- `POST /rentals/:id/charges/installments` **IK** `{ purpose (≠ CAUTION), method, description? (OTHER),
  finePercent?, interestPercent?, items[{amount, dueDate, label?}] }` → 201 `{ created, skipped }` (207 `PARTIAL`).
  O NOSSO parcelamento (N cobranças independentes, não o parcelado do Asaas). Dedup por (finalidade, vencimento) →
  `skipped`; todas → 409. `failed[].index`/`skipped[].index` = a posição no `items` que você mandou.
- **Regras de cobrança da locação.** Toda escrita abaixo responde a **visão de cobrança** (o corpo do `GET .../billing`),
  para o front atualizar todos os cards de uma vez.
  - `GET /rentals/:id/billing?from=&through=` → `{ rentalId, today (Brasília), ratePeriod, autoBilling{enabled,
    channel asaas|manual, timing, canEnable, nextDueDate, nextAmount}, rateSegments{items[{from, rate, ratePeriod,
    debtShare, debtSharePeriod}], current, minFrom, firstUncovered, debtsSettled}, skipWeekdays[], waivedDays[{date,
    reason, showInReport}], rentCredits[{id, date, amount, reason, showInReport}], reconcileFrom, receipts{items[{id,
    amount, receivedAt, notes, createdAt…}], credit}, reconciliation|null, paidThrough, debtPart, period }`. A
    conciliação é a mesma conta da gestão (`reconcileRent`), recortada pelo período opcional.
    **Fim do contrato (1.99.0):** `autoBilling.endsOn` (yyyy-mm-dd|null), `daysToEnd` (null = em aberto; negativo =
    já passou) e `termExpired` (ATIVA com o fim no passado: a cobrança parou). A série de aluguel termina na data de
    fim — a última semana/mês sai proporcional e vence no fim — e `nextDueDate` fica null depois dela.
  - `PUT /rentals/:id/auto-billing` **IK** `{ enabled, channel? (asaas|manual), firstDueDate? }` → `{ billing,
    firstCharge: Cobrança|null, firstChargeError }`. Ligar só em ATIVA (409). Com `firstDueDate` a 1ª cobrança de
    aluguel sai na hora (dedup pelo dia; o job de hora em hora segue a série a partir dela) — sugestão em
    `autoBilling.nextDueDate`/`nextAmount`. Como na gestão é best-effort: falha do Asaas aí NÃO desfaz o "ligar" e
    volta em `firstChargeError`. Desligar mantém o canal para a próxima vez. `firstChargeAmount: "PRORATED"` cobra
    só os dias do início da locação ao vencimento (pós-pago, fora da diária, pedaço menor que um ciclo) e grava o
    corte (trecho `restart` no dia seguinte + "contar a partir de" = início) para o extrato ver o mesmo pedaço.
    `firstChargeWhen: "NEAR_DUE"` (1.79.0) não emite agora: guarda a data (não pode ter passado) e o job emite a
    1ª cobrança na antecedência da periodicidade (diária no dia, semanal 3, mensal 10 dias antes); já dentro da
    janela, sai na hora. O billing traz `autoBilling.leadDays` e `autoBilling.pendingFirstCharge {dueDate, amount,
    issueOn}|null`. Desligar descarta a pendência.
  - `GET /rentals/:id/auto-billing/first-charge?firstDueDate=` → `{ full, prorated: {amount, from, through, days,
    cycleDays}|null }` — a prévia da 1ª cobrança inteira × proporcional (null = não cabe proporcional).
  - `GET /rentals/:id/rate-segments/preview?from=&ratePeriod=` → `{ periodChanged, preview{start, firstDue,
    shiftedFrom, catchUp, partialFrom}|null }` — a prévia da troca de periodicidade (mesma função do diálogo).
  - `POST /rentals/:id/rate-segments` **IK** `{ from (depois de `minFrom`), rate, ratePeriod, debtShare?,
    debtSharePeriod? }` → `{ billing, billed }`. Só acrescenta no fim. Troca de periodicidade com automação ligada e
    locação ATIVA emite o acerto NA HORA (`billed` = quantas saíram).
  - `DELETE /rentals/:id/rate-segments/last` → billing. Desfaz o último (o inicial não → 422).
  - **Trocar vencimento** (dia e/ou ciclo): `GET /rentals/:id/due-change/preview?ratePeriod=&weekday=&monthDay=&rate=`
    → `{ plan{from, segment, bridge{start,end,due,amount}|null, first{start,end,due,amount}, uncharged}, overdue[{id,
    dueDate, amount, surcharge, total}], autoBilling }` (`surcharge`/`total` = multa/juros até hoje, a conta da lista de cobranças) e `POST /rentals/:id/due-change` **IK** `{ ratePeriod (DAILY|WEEKLY|MONTHLY),
    weekday? (1–6, semanal: o dia do VENCIMENTO; domingo → 422), monthDay? (mensal, 1..billing.dueChange.maxMonthDay), rate,
    notBefore? (yyyy-mm-dd: o ciclo novo não começa antes; sem ela, o quanto antes) }` (a prévia aceita os mesmos na query) →
    `{ billing, billed, plan }`. Vira um trecho com `restart: true` (corta o ciclo mesmo sem trocar a periodicidade).
    Começa no primeiro dia ainda não cobrado, nunca antes de hoje: nada cobrado é refeito (a cobrança vencida em
    `overdue` segue com multa/juros) e nenhum ciclo fechado do extrato se move. `bridge` = o pedaço do ciclo velho até
    a troca, cobrança própria proporcional (pós-pago: vence na véspera do ciclo novo; pré-pago: no começo do pedaço);
    da diária não há pedaço (as diárias seguem até a véspera). `uncharged` = ciclos velhos inteiros já vencidos sem
    cobrança (a troca não os emite). Mesmo ciclo e valor sem pedaço → 422 "Nada muda". Trecho futuro já marcado → 422
    (desfaça antes). `billing.rateSegments.items[]` ganha `restart?` e `billing.dueChange = { maxMonthDay }` (27 no
    pós-pago, 28 no pré-pago).
  - `PUT /rentals/:id/skip-weekdays` `{ weekdays: number[] (0=Dom..6) }` → billing. Só na diária; os 7 → 422.
  - `POST /rentals/:id/waived-days` `{ date, reason?, showInReport? }` → billing (só em dia de diária → 422) ·
    `DELETE /rentals/:id/waived-days/:date` → billing (dia que a regra não cobra → 422).
  - `POST /rentals/:id/rent-credits` `{ date, amount, reason, showInReport? }` → billing (desconto em dinheiro, qualquer
    periodicidade; conta como pagamento) · `DELETE /rentals/:id/rent-credits/:creditId` → billing.
  - `PUT /rentals/:id/reconcile-from` `{ from: YYYY-MM-DD|null }` → billing ("Contar a partir de").
  - `POST /rentals/:id/rent-receipts` **IK** `{ amount, receivedAt, notes? }` → 201 billing. Pix recebido na NOSSA conta
    (só valor + dia). A baixa é DERIVADA: redistribuída da cobrança manual de aluguel mais antiga em aberto para a
    frente (Asaas e baixa à mão ficam intactas); a sobra é `receipts.credit`, que quita a próxima cobrança gerada.
    `DELETE /rentals/:id/rent-receipts/:receiptId` → billing (as baixas são refeitas sem ele).
  - `billing.timeline` = a ordem da lista "Cobranças" da gestão: `[{kind: "charge", date, chargeId} | {kind: "waived",
    date, reason, showInReport}]`, mais recente primeiro — os abonos intercalados (senão o dia abonado vira buraco).
- **Extrato do cliente** (o mesmo da tela e do PDF da gestão).
  - `GET /rentals/:id/statement?from=&through=&mode=OLDEST|BY_DAY` → `{ available: true, customerName, vehicleLabel,
    plate, generatedAtLabel, debts[{label, description, amount, balance}], statement{mode, from, through, days[],
    cycles[], balance, credit, totalPaid, paidThrough…}, labels{ totals{expected, paid, advance}, totalsState{label,
    state}, closingLegend, cycles[{range, state, due, payments[{text, note}]}] } }`. `OLDEST` = saldo devedor (padrão),
    `BY_DAY` = dia a dia. `labels.cycles[i]` acompanha `statement.cycles[i]` com os textos que a gestão imprime ("Pago
    com atraso", "R$ 15,00 foi para 20/10/26"…) — não reescreva dinheiro no front. Sem razão de aluguel ainda →
    `{ available: false, message }`.
  - `GET /rentals/:id/statement/pdf?…` → `application/pdf` (Bearer → blob; nome padrão no Content-Disposition).
  - Portal: `GET /me/rentals/:id/statement` e `GET /me/rentals/:id/statement/pdf` (só a própria locação, senão 404).
- `GET /vehicles/:id` → ganhou `suppliers[{ linkId, supplier{id, name}, monthlyAmount, active }]` ("Custos fixos do
  veículo"; o valor POR VEÍCULO é o que conta na projeção). Vincular/editar/desvincular: rotas de `/suppliers` já
  existentes.
- `GET /vehicles/:id/datasheet` → `application/pdf` (ficha técnica, com Bearer).
- `GET /rentals/:id` → ganhou `billingDayLabel` ("Segunda-feira" / "Todo dia 5" / "Todos os dias, exceto domingo";
  semanal sem dia gravado = o dia da semana da última cobrança, ou do início antes da 1ª) e `customer.document` (CPF).
- **Rescisão da locação** (locação ATIVA só sai por aqui; "Cancelada" é para a que ainda não começou). Rótulos dos
  motivos em `GET /labels` → `RENTAL_TERMINATION_REASON_LABELS`.
  - `GET /rentals/:id/termination/preview?date=YYYY-MM-DD` (padrão hoje, Brasília) → `{ date, chargesToCancel[{id, dueDate,
    amount, channel, description, purpose}], autoBillingEnabled, vehicle{id, plate} }` — o que a rescisão naquele dia
    cancelaria: as cobranças EM ABERTO que vencem DEPOIS dele (Asaas e manuais). As vencidas até o dia ficam (dívida do
    cliente). Nada muda.
  - `POST /rentals/:id/termination` **IK** `{ date, reasons: [END_OF_TERM|CUSTOMER_REQUEST|NON_PAYMENT|
    VEHICLE_REPOSSESSED|CLAIM|BREACH|OTHER] (≥ 1), otherReason? (obrigatório com OTHER), notes? }` → `{ rental (detalhe +
    termination), cancelledCharges[{id}], failures[{id, message}] }`. Efeitos: status RETURNED, `endDate = date` (acerto e
    extrato vão até ele), rescisão gravada, cobrança automática DESLIGADA, veículo AVAILABLE (SYSTEM), eventos
    `rental.status_changed`/`payment.deleted`; depois cancela (exclui no Asaas e aqui; manual só aqui) cada cobrança em
    aberto com vencimento > `date` — uma a uma: falha do Asaas NÃO desfaz a rescisão, volta em `failures` (cancele depois
    com `DELETE /charges/:id`). Não ATIVA → 409; data antes do início ou no futuro → 422 `fields.date`; sem motivo → 422
    `fields.reasons`; OTHER sem texto → 422 `fields.otherReason`.
  - `GET /rentals/:id` → `termination{ date, reasons[], otherReason, notes, byName, at }|null`. No PORTAL
    (`/me/rentals[/:id]`, e no `customer-view`, que é a visão do cliente) só `termination{ date }|null` — o motivo (ex.:
    inadimplência) nunca aparece para o cliente.
  - Extrato (JSON e PDF): `termination{ dateLabel, reasons|null }` — "Rescindida em dd/mm/aaaa", com os motivos só no
    extrato da equipe.
  - O `PATCH /rentals/:id/status` ACTIVE → RETURNED/CANCELLED segue existindo (telas Next antigas); o webapp usa só a
    rescisão.
- `GET /rentals/:id/customer-view` → `{ rental, sections }`: "ver como cliente" — EXATAMENTE o que o locatário vê
  (`rental` = `GET /me/rentals/:id`, `sections` = `GET /me/rentals/:id/sections`), mesma divulgação progressiva.
- **Asaas na lista de clientes**.
  - `GET /customers` → cada item ganhou `asaasLinked` (tem cliente vinculado no Asaas).
  - `GET /customers/asaas-directory` → `{ asaasOnly[{id (cus_…), name, document, email, phone}], reconcilable[{customerId,
    customerName, document, asaasCustomerId}], inBothDocuments[] (CPFs só-dígitos nos dois lados = "Em ambos"), error }`.
    Read-through (os 100 primeiros do Asaas), casando por CPF. Asaas fora → listas vazias + `error`.
  - `POST /customers/:id/asaas-link` `{ asaasCustomerId }` → detalhe do cliente. Vincula ao MESMO CPF no Asaas (outro
    CPF/inexistente → 422 `fields.asaasCustomerId`).
  - `POST /customers/import-from-asaas` `{ asaasCustomerId }` → 201 detalhe. Traz um "Só no Asaas" já vinculado; nome,
    CPF, e-mail e telefone vêm do ASAAS (lidos no servidor, nunca do corpo). É um esboço: complete com
    `PUT /customers/:id`. Fora do `asaasOnly` → 422; CPF já existe aqui → 409.
- **Financeiro — complementos**.
  - `GET /finance/delinquency` → ganhou `overdueRate` (% vencido ÷ (vencido + a vencer), por valor, 1 casa).
  - `GET /finance/to-collect` → cada item ganhou `invoiceUrl` e `pix{encodedImage, payload, expirationDate}|null`
    (só cobrança do Asaas em aberto).
  - `GET /debts` → cada item ganhou `paymentCount` e `documentCount`. `GET /debts/:id` → `payments[].createdByName`.
  - `POST /debts/preview` (mesmo corpo do `POST /debts`) → `{ elapsedPeriods, interest, total, perPeriod,
    installmentAmount|null, firstDue|null, lastDue|null }` — a prévia do diálogo com as MESMAS funções do domínio, "de
    hoje", sem pagamentos. Nada é gravado.
  - `POST /debts/:id/payments/preview` `{ amount, surcharge?, discount? }` → `{ outstanding, amortized, remaining,
    settles, exceeds }` ("Sobra R$ x depois deste pagamento"; `exceeds` = o POST recusaria).
  - Exportações do extrato: `GET /finance/statement/exports` → `{ items[{id, source, startDate, endDate, exportedAt,
    fileName, rowCount, size, createdByName}] }` · `POST /finance/statement/exports` **IK** `{ sources: ("ASAAS"|"INTER")[],
    start, end }` → 201 `{ files[{id, fileName}], failures[{source, label, message}] }` (um .xlsx por origem, guardado;
    origem fora do ar volta em `failures` sem anular a outra) · `GET /finance/statement/exports/:id` → o .xlsx (o MESMO
    arquivo de quando foi exportado) · `DELETE /finance/statement/exports/:id` → 204.
  - `GET /finance/statement/bank-pdf?start=&end=` → `application/pdf`, o extrato OFICIAL do Inter (padrão: 30 dias).
  - `GET /finance/transfers` → `{ items[{id, sourceAccount, purpose, amount, pixKeyType, pixOwnerName, description,
    customer{id,name}|null, reimbursementRequestId, endToEnd, status, createdAt}] }` — HISTÓRICO, só leitura, dos pix já
    emitidos antes de a saída de dinheiro sair do sistema. Não existe rota para emitir pix. A chave pix não sai.
- **Empresa e integrações**.
  - `PUT /company` `{ document (CNPJ numérico ou alfanumérico), legalName, tradeName, representative?, email?, phone?,
    whatsapp? (só dígitos com DDI — destino do briefing do questionário), address{line, number, complement,
    neighborhood, city, state, zip} }` → o corpo do `GET /company`. Substitui; validação do domínio → 422.
  - `GET /company/integrations` → `{ items[{ provider, label, hint, configured, active, fields[{ key, label, secret,
    required, placeholder, multiline, options[{value, label}], choices[{value, label}], file, accept, help, value,
    isSet }] }] }` — o catálogo +
    o que está guardado, para montar o formulário. Campo SECRETO vem sempre com `value: ""`; só `isSet` diz se há
    valor. Segredo nunca sai do servidor. `choices` = escolha única (select). Provider `ai` (desde 2026-11-09, no
    lugar do `GEMINI_*` do env): `provider` (anthropic|openai|gemini), `model` (nome exato no provedor) e `apiKey`
    (secreta). Sem os três, a IA fica desligada (`GET /contracts/options` → `aiEnabled: false`).
  - `PUT /company/integrations/:provider` `{ values: { <key>: string | string[] }, active }` → `{ items }`. **Só ADMIN**
    (403 para AGENT — mais estrito que a gestão: são as chaves do gateway). Segredo em BRANCO mantém o guardado;
    grupo de checkbox = lista (ou texto separado por espaço); campo de arquivo = o CONTEÚDO em texto (ex.: PEM).
    Obrigatório faltando → 422; provider desconhecido ou valor fora das `choices` → 422. Vale sem deploy.
  - `POST /company/integrations/:provider/test` → `{ ok: true, message }` — teste AO VIVO: `clicksign` (lê 1 envelope)
    e `inter` (mTLS + OAuth: token, validade, scopes) e `ai` (uma pergunta curta ao modelo salvo). Outros → 422;
    credencial errada → erro com a mensagem do provedor.
  - `GET /company/integrations/inter/webhook` → `{ url|null }` (o callback registrado no Inter) ·
    `POST /company/integrations/inter/webhook` `{ url (https pública) }` → `{ transferUrl, pixInUrl|null }` (registra os
    NOSSOS callbacks — só notificação de entrada, nada move dinheiro; o caminho da rota é acrescentado se vier só o
    domínio; pix recebido é pulado sem chave pix de recebimento). Não-https → 422.
- **Modelos e CRM**.
  - `GET /proposal-templates?active=all` → todos (sem o parâmetro, só os ativos), itens com `active`.
    `GET /proposal-templates/:id` → `{ id, name, slug, version, active, bodyHtml, clauses[{key, label, html}],
    createdAt, updatedAt }` · `POST /proposal-templates` `{ name, bodyHtml, clauses[{label, html}], active? }` → 201
    (a `key` da cláusula sai do rótulo; linha em branco é ignorada) · `PUT /proposal-templates/:id` (mesmo corpo) ·
    `DELETE /proposal-templates/:id` → 204 · `GET /proposal-templates/variables` → o catálogo de variáveis (mesmo
    formato de `/contract-templates/variables`).
  - `POST /inspection-requirements` `{ vehicleTypeId, label, kind (PHOTO|READING|CHECK), required }` → 201 `{ id, key,
    label, required, position, kind }` (vai para o FIM da lista do tipo) · `DELETE /inspection-requirements/:id` → 204
    · `PUT /inspection-policy` `{ fullEveryDays, kmEveryDays, kmEveryKm, kmOnMaintenance }` → a política.
  - `GET /crm/options` → ganhou `channels[{key, label, utmSource, utmMedium}]` (canais do link de campanha).
  - `GET /crm/campaign-links` → `{ items[{ id, code, url (o short-link `/l/<code>` para publicar), label, channel,
    channelLabel, utmSource, utmMedium, utmCampaign, utmTerm, utmContent, isTest, active, createdAt }] }` ·
    `POST /crm/campaign-links` `{ label, channel, utmCampaign, utmSource?, utmMedium?, utmTerm?, utmContent?, isTest? }`
    → 201 (o canal preenche source/medium; "outro" exige digitar) · `DELETE /crm/campaign-links/:id` → 204 ·
    `POST /crm/campaign-links/:id/test-lead` → 201 `{ leadId }` ("Simular lead", lead de teste).
  - `DELETE /crm/leads?test=true` → `{ deleted }` — apaga TODOS os leads de teste (e anexos). Sem `test=true` → 422.
- **Vistoria pela gestão**.
  - `GET /inspections` → cada item ganhou `performedByName` (o agente que fez, ou o locatário).
  - `POST /inspections` (multipart: `vehicleId`, `rentalId?` (tem de ser locação DESSE veículo, senão 422
    `fields.rentalId`), `performedBy` (LESSOR = o agente, gravado como autor | LESSEE = feita pelo locatário,
    gravada no cliente da locação), `type` FULL|KM, `mileage`, `notes?`, `photo_<key>`, `check_<key>`) → 201 `{ id }`.
    Tudo num request só; requisitos em `GET /inspection-requirements` pelo tipo do veículo. Foto obrigatória faltando
    → 422 (a mensagem lista quais).
  - `DELETE /inspections/:id` → 204 (as fotos vão junto).
- **Cliente (ficha)**.
  - `PATCH /customers/:id/flags` `{ isTest?, excludeFromMetrics? }` → `{ isTest, excludeFromMetrics }` ("Cliente de
    teste" / "Fora das métricas"; mande ao menos um, senão 422).
  - `GET /customers/:id/charges` → `{ items: [Cobrança] }` — as NOSSAS cobranças dele (os dois canais, com ou sem
    locação — inclusive as manuais avulsas, que não aparecem em outro lugar). O lado do Asaas é
    `/customers/:id/asaas-charges` (`paymentId` lá = `id` aqui).
  - Carteira pela equipe (cadastrar chave NÃO é saída de dinheiro): `GET /customers/:id/wallet` → `{ items[{id, label,
    isDefault, pixKey, pixKeyType, ownerName, ownerDocument, bank, validatedAt}] }` · `POST /customers/:id/wallet/preview`
    `{ pixKeyType, pixKey }` → `{ ownerName, bank, ownerDocument }` (não achou → 422 `fields.pixKey`) ·
    `POST /customers/:id/wallet` `{ pixKeyType, pixKey, label? }` → 201 chave (valida no DICT) ·
    `PUT /customers/:id/wallet/:methodId/default` → 204 · `DELETE /customers/:id/wallet/:methodId` → 204. Limite: 20
    consultas DICT/min por usuário.
  - `GET /customers/:id/notifications` → `{ items[{id, event, enabled, emailEnabledForCustomer, smsEnabledForCustomer,
    whatsappEnabledForCustomer, phoneCallEnabledForCustomer, scheduleOffset}], linked, error }` (read-through do
    Asaas; fora do Asaas → `linked: false`) · `PUT /customers/:id/notifications` `{ items[mesmos campos] }` → o GET
    (regrava no Asaas; sem vínculo → 422; Asaas recusando → 502). O GET traz também `allDisabled` (todas desligadas).
  - `PUT /customers/:id/notifications/disabled {disabled: boolean}` → o GET: "Desligar todas as notificações" (Asaas
    `notificationDisabled` do cliente; os avisos por evento ficam como estão e voltam ao religar; aplicar modelo não religa).
  - `GET /signatures?ownerType=&ownerId=` (+ `status`, `q`, paginação) → os pedidos sobre os PDFs daquele dono
    (seções "Assinaturas" do cliente e da locação).
  - `GET /customers/:id/debts` → cada item ganhou `weeksToPayOff` ("~N semanas para quitar": só o 1º débito em aberto
    da fila, pela parte de débito semanal; senão null).
- **Contratos + CNH** (o fluxo "Gerar contrato" da gestão).
  - `PUT /customers/:id/cnh` `{ driverLicense, issuedAt, validUntil }` → `{ ok, number, issuedAt, validUntil }`
    (`ok` = válida hoje). 422 `fields.driverLicense|issuedAt|validUntil`.
  - `GET /contracts/options` → `{ aiEnabled }` — esconda "Personalizar com IA" (contratos E propostas) quando false.
  - `GET /rentals/:id/contracts` → `{ items[{ id, rentalId, status (DRAFT|SENT|SIGNED|VOID), templateId,
    templateVersion, signedAt, createdAt, document|null }] }`.
  - `GET /rentals/:id/contracts/draft?templateId=` → `{ id, rentalId, templateId, html, version, updatedVia
    (editor|chat|mcp|template), updatedAt, canUndo, cnh{ok, number, issuedAt, validUntil}, aiEnabled }`: o
    **rascunho salvo no servidor** (desde 2026-11-11) — o em andamento, ou um novo com o CORPO mesclado do modelo
    (cláusula de caução pelo tipo; o bloco de assinaturas fica fora — é refeito no servidor na prévia/geração). Um
    por locação + modelo; o editor, o chat e o MCP mexem no MESMO texto. Sem CNH válida → 422 `fields.cnh`;
    locação retroativa → 409. HTML cru: sanitize.
  - `GET /contract-drafts/:id` → rascunho (sem `cnh`/`aiEnabled`). `PUT /contract-drafts/:id` `{ html, version }` →
    rascunho (versão + 1; texto igual = sem mudança): o salvamento automático do editor. `version` é a que a tela
    leu: alguém salvou depois → 409 `fields.version` (a atual). `POST /contract-drafts/:id/undo` `{ version }` →
    volta ao texto anterior à última alteração (de quem quer que seja; nada a desfazer → 422).
    `POST /contract-drafts/:id/reset` `{ version }` → mescla de novo do modelo (o texto de agora fica desfazível).
    Cada mudança emite `contract_draft.updated` `{ id, rentalId, templateId, version, via }` (só staff). Gerar o
    contrato (`POST /rentals/:id/contracts`) descarta os rascunhos da locação.
  - `POST /contracts/personalize` `{ html, instructions, rentalId? }` → `{ html }` (IA; nada gravado; falha/IA
    desligada → 502). Tokens e custo da chamada vão para `AiUsage` (staff + locação).
  - `POST /contracts/preview` `{ rentalId, templateId, html }` → `application/pdf` (corpo + assinaturas; nada gravado).
  - `POST /rentals/:id/contracts` **IK** `{ templateId, html, reviewed: true, dismissals?[{findingId, reason}] }` → 201
    contrato. Congela o snapshot, gera o PDF e anexa à locação em "Contrato". Mesmas travas do draft (409 retroativa,
    422 `fields.cnh`). **Revisão que bloqueia (1.76.0, 07/12/2026):** qualquer problema das regras fixas → 422; achado
    ALTO da revisão por IA sem justificativa (10+ letras) → 422 `fields.aiReview` (reabra a revisão). As justificativas
    ficam no contrato (`aiReview`) e os achados vão para `reviewWarnings`.
  - `POST /rentals/:id/contracts/review` `{ html, templateId? }` → `{ summary[], issues[{code, message}], ai{ status
    (ok|off|failed), findings[{id, kind (coherence|legal), severity (high|low), quote, problem, suggestion}], message? } }`.
    `GET …/review?documentId=` → o mesmo sobre o texto congelado + `ai.dismissals[]`, `contractId` e `signer`.
    `POST …/review/justify` `{ documentId, dismissals[{findingId, reason}] }` → a revisão por IA gravada (antes de
    enviar para assinatura). Enviar o pedido de assinatura com problema ou achado alto sem justificativa → 422.
    IA desligada ou falhando não bloqueia (`status` off/failed).
  - `DELETE /contracts/:id` → 204 (o PDF vai junto; PDF em pedido de assinatura → 409, exclua o pedido antes).
- **NF (NFS-e, read-through do Asaas — nada nosso é gravado)**. NF = `{ id (inv_…), status (SCHEDULED|AUTHORIZED|
  CANCELED|ERROR…), number, value, serviceDescription, effectiveDate, pdfUrl, rentalId|null }`.
  - `GET /rentals/:id/invoices` → `{ items: [NF], suggestions{ rentMonths[{key YYYY-MM, label, sum,
    serviceDescription}], caution{sum, serviceDescription} }, error }`. NFs DESTA locação + o que o diálogo da
    gestão pré-preenche (Aluguel = soma das cobranças de aluguel do mês, "Competência <mês>"; Caução = soma das de
    caução). Asaas fora → `items: []` + `error` (as sugestões vêm igual).
  - `POST /rentals/:id/invoices` **IK** `{ value, serviceDescription, effectiveDate? (padrão hoje) }` → 201 NF (nasce
    SCHEDULED). Pegue valor/descrição das `suggestions` (na gestão a descrição é fixa; o valor, editável). Asaas
    recusando (config fiscal, cadastro do cliente incompleto) → 502 com a mensagem dele.
  - `GET /customers/:id/invoices` → `{ items: [NF], error }` — todas do cliente, qualquer status; `rentalId: null` =
    solta (vinculável).
  - `POST /invoices` **IK** `{ customerId, rentalId?, value, description }` → 201 NF. NF avulsa do Financeiro (data =
    hoje; locação tem de ser do cliente).
  - `DELETE /invoices/:invoiceId` → 204. **Cancela** no Asaas (fora da janela do município → 502).
  - `POST /invoices/:invoiceId/link` `{ rentalId }` → 204. Vincula NF solta à locação (o Asaas só aceita em alguns
    status → 502).
- `POST /charges` **IK** `{ customerId, rentalId?, purpose, method, description?, finePercent?, interestPercent?,
  amount + dueDate | items[{amount, dueDate, label?}] }` → 201 `{ created: [Cobrança] }`. Avulsa do Financeiro /
  ficha do cliente: cliente obrigatório, locação opcional (tem de ser dele → 422 `fields.rentalId`). Com locação e
  finalidade ≠ OTHER a descrição é a padrão dela; senão o texto livre (ou "Cobrança avulsa"). `items` = parcelado
  (o `label` vira "— Parcela 1/3" na descrição). Lote com parte criada → **207** `{ code: "PARTIAL", created,
  failed[{index, code, message}] }`; nenhuma criada → o erro da 1ª (422/502). 422 de item: `items.<i>.amount|dueDate`.
- `POST /charges/manual` **IK** `{ customerId, rentalId?, purpose (padrão RENT), method, amount, dueDate, label?,
  settled, paidValue?, paidAt? }` → 201 Cobrança. "Registrar recebimento" FORA do Asaas (nada vai ao gateway):
  `amount`/`dueDate` = quanto/quando devia; `settled: true` + `paidValue`/`paidAt` nasce RECEIVED (o caso comum,
  retroativo), senão PENDING (dá baixa depois). Conta na inadimplência. 422 `fields.amount|dueDate|paidValue|paidAt|
  customerId|rentalId`.
- `GET /customers/:id/asaas-charges` → `{ items[{ id (pay_…), description, value, dueDate, status, billingType,
  invoiceUrl, paidDate, rentalId|null, paymentId|null, amounts, situation }], error }` — TODAS as cobranças do cliente no Asaas
  (read-through), inclusive as criadas fora do sistema, como a ficha do cliente da gestão. `rentalId: null` = sem
  locação (vinculável abaixo); `paymentId` = a nossa linha por trás (null = só no Asaas). Cliente fora do Asaas →
  `items: []`; Asaas fora → `items: []` + `error`.
- `POST /charges/:chargeId/link` `{ rentalId }` → 204. Aqui o id é o **do Asaas** (`pay_…`, das cobranças criadas
  fora do sistema listadas em `/customers/:id`): grava a locação como externalReference lá, em qualquer status. A
  nossa cópia chega no próximo sync.
- `POST /finance/sync` → `{ imported, updated, skipped }`. "Sincronizar do Asaas" (resolve webhook perdido e
  `NOT_RECORDED` de cobrança com locação). Pode demorar.
- `GET /customers?q=&status=all|active|prospect&test=real|test|all&app=pwa|browser` → item `{ id, name, email, phone,
  document, status, isTest, lastLoginAt, pwaFirstUsedAt, pwaLastUsedAt, pwaInstalledAt, createdAt }`. `app=pwa` =
  já usou o app instalado ou clicou em "Instalar"; `app=browser` = nenhum dos dois; ausente = todos.
- `GET /customers/:id` → item + dados pessoais, `address{}`, `emergencyContacts[{name, relation, phone, email}]` (até 5; `emergencyContact{}` = o 1º, compatibilidade), CNH, `asaasCustomerId`,
  `excludeFromMetrics`, `rentals[]`, `documents[]`
- `POST /customers` `{ name, email, phone, document (CPF), maritalStatus?, profession?, birthDate? (yyyy-mm-dd), rg?,
  emergencyContacts?[{name?, relation?, phone?, email?}] (substitui a lista; os campos antigos `emergencyContact*` ainda viram uma lista de 1), addressLine?,
  addressNumber?, neighborhood?, complement?, city?, state?, zip?, leadId? }` → 201 `{ customer (= GET /:id sem
  rentals/documents), asaas }`. `leadId` = conversão: liga o lead ao cliente (lead inexistente → 404 antes de
  criar). Nacionalidade fixa ("Brasileiro(a)"), como na gestão. 422 com `fields`; CPF/e-mail repetido → 409
  `fields.document|email`.
- `PUT /customers/:id` (mesmo corpo, substitui) → `{ customer, asaas }`
- **`asaas`** = `{ synced: true }` ou `{ synced: false, error }`: depois de salvar, o cliente sobe para o Asaas
  (acha ou cria por CPF + perfil completo, pré-requisito de NF). É best-effort como na gestão: falha NUNCA
  desfaz o salvamento local. `error` é a descrição do Asaas (ex.: CPF/e-mail recusado lá) ou "Falha na
  comunicação com o Asaas (<status>)"; sem credencial configurada, a mensagem da config. Mostre como aviso.
- `DELETE /customers/:id` → 204 (apaga os documentos dele junto; o Asaas não é tocado). Com locação → 409.
- `GET /maintenances?q=&type=&vehicleId=&rentalId=` → item `{ id, type, performedAt, services, serviceDetails,
  cost, mileage, provider, registeredBy: "STAFF"|"CUSTOMER", vehicle{id,plate,label}, rental{id,code}|null }`
- `GET /maintenances/:id` → + `description, registeredBy, performedByName, rental{id,code,customer{id,name}}|null,
  documents[]`
- **Km e foto do painel obrigatórios em toda manutenção nova (1.70.0)**: `POST /maintenances` pede `mileage` e a foto — multipart com os campos em JSON no campo `data` + `odometerPhoto` (imagem), ou JSON com `maintenanceRequestId` (vale a foto do pedido); `PUT` também pede `mileage`. Portal `POST /me/rentals/:id/maintenances` pede `mileage` + `odometerPhoto` (salvo com `maintenanceRequestId`). Aprovar reembolso com `mode: NEW` usa o km/foto do pedido de reembolso (sem foto → 422: anexe ao pedido).
- `POST /maintenances` `{ vehicleId, rentalId?, type (PREVENTIVE|CORRECTIVE|REVISION|OTHER), performedAt (yyyy-mm-dd,
  retroativo ok), services? [CODE], serviceDetails? {CODE: especificação}, mileage?, cost?, provider?, description? }`
  → 201 + detalhe (formato do GET /:id). Registrada em nome do staff do Bearer. Veículo/locação inexistente → 422
  `fields.vehicleId|rentalId`; sem data → 422 `fields.performedAt`. `serviceDetails` só guarda serviços marcados.
  `mileage` entra no km atual do veículo.
- `PUT /maintenances/:id` (mesmo corpo sem vehicleId/rentalId; substitui) → detalhe. Não troca veículo/locação nem
  quem registrou. `DELETE /maintenances/:id` → 204 (+ anexos; o reembolso que veio dela continua, sem o elo).
- Anexos: `POST /documents` com `ownerType=MAINTENANCE` (abaixo).
- `GET /maintenances/providers` → `{ items: string[] }` — oficinas já usadas (sugestão do combobox criável).
- **Livrinho/MCP** (1.74.0): `definir_regra_de_manutencao {locacao, regra: empresa|cliente_cuida_do_oleo}` (escrita com
  prévia e confirmação, ligada por padrão) chama o mesmo `setMaintenanceRule`.
- **Nota ou recibo + comprovante de pagamento** (1.101.0/1.101.1, 28/12/2026). `POST /me/reimbursements` exige `receipt`
  (nota fiscal ou recibo) e `paymentProof` (comprovante), repetíveis, na mesma requisição → faltou: 422
  `fields.receipt|paymentProof`; com `maintenanceId` o `receipt` é opcional (vale o da manutenção). Em
  `POST /me/rentals/:id/oil-changes` **nada é obrigatório** (nem `mileage` nem `odometerPhoto`) e o campo `files`
  deixou de ser lido. Não gravou um arquivo enviado = o registro é desfeito. WhatsApp: mesma regra.
- **"Pode pedir reembolso" por locação** (1.100.0, 28/12/2026). `POST /rentals/:id/maintenance-rule {rule,
  allowsReimbursement?}`: só pesa na `CUSTOMER_OIL` (nasce `false`; omitido = fica como está; `COMPANY` zera). O detalhe
  da locação, `GET /me/rentals` e `sections` trazem `allowsReimbursement` (sempre `true` na `COMPANY`).
  `POST /me/reimbursements` → 409 quando `false`. `sections.reimbursements` traz também os pedidos feitos antes de a
  regra mudar (antes vinha `[]` na `CUSTOMER_OIL`). Livrinho/MCP: `definir_regra_de_manutencao {…, pode_pedir_reembolso?}`.
- **Regra de manutenção + tipo do pedido** (1.73.0, 05/12/2026). Locação: `maintenanceRule` (`COMPANY` padrão |
  `CUSTOMER_OIL` = o cliente paga óleo e corretivas) no detalhe; `POST /rentals/:id/maintenance-rule {rule}` → a locação.
  `GET /rentals/:id/care-history` → `{ rule, ruleLabel, oilIntervalKm (1000), oil{ changes[{id, performedAt, mileage,
  byCustomer, kmSincePrevious, daysSincePrevious, late}], lastKnownMileage, lastKnownMileageAt, kmSinceLastChange,
  overdue, lateCount }, maintenances[{id,type,performedAt,mileage,services,byCustomer,description}],
  requests[{id,kind,kindLabel,status,description,mileage,createdAt,resolvedAt}] }` (mais antigo primeiro; troca de óleo
  = manutenção com `FLUIDS`). Pedido: `kind` (`PREVENTIVE|CORRECTIVE|null` nos antigos) nos itens, filtro `?kind=` e
  campo `kind` no `POST` (opcional para a equipe, **obrigatório no portal**). Portal com `CUSTOMER_OIL`: `sections`
  traz `maintenanceRule`, `oilIntervalKm` e `oil{changes[…+documents], lastKnownMileage, kmSinceLastChange, overdue}`
  (null na outra regra) e `reimbursements: []`; `POST /me/reimbursements` → 409; `POST /me/rentals/:id/oil-changes`
  multipart `mileage, odometerPhoto, performedAt?, files*` → 201 `{id}` (manutenção PREVENTIVE/FLUIDS do cliente, custo
  null; 409 na regra COMPANY). `toPortalRentalDto` traz `maintenanceRule`.
- **Pedidos de manutenção** (1.68.0) — o que alguém viu que o veículo precisa e ainda não foi feito. Km do painel e foto
  do hodômetro obrigatórios. `GET /maintenance-requests?status=OPEN|DONE|DISMISSED&vehicleId=&rentalId=&customerId=&q=`
  → `{ items[{ id, status, origin (CUSTOMER|STAFF|ASSISTANT), description, services, mileage, createdAt,
  vehicle{id,plate,label}, rental{id,code}|null, customer{id,name}|null, requestedByName, resolvedByName, resolvedAt,
  resolutionNote, maintenance{id,performedAt,cost}|null, customerDebt{id,amount}|null, documents[] }], openCount }`
  (abertos primeiro). `POST /maintenance-requests` multipart `vehicleId, description, services*, mileage,
  odometerPhoto, photos*` → 201 (liga sozinho à locação ATIVA do veículo; foto não salva = pedido desfeito).
  `GET|DELETE /maintenance-requests/:id` (excluir só em aberto). `POST /:id/maintenance {maintenanceId}` (vincula a
  uma existente do mesmo veículo; copia km se faltar e as fotos), `POST /:id/dismiss {note}`, `POST /:id/reopen`.
  Manutenção nova a partir do pedido: `POST /maintenances` com `maintenanceRequestId`; cobrar do cliente:
  `POST /customers/:id/debts` com `maintenanceRequestId`. Portal: `GET|POST /me/rentals/:id/maintenance-requests`
  (multipart `description, mileage, odometerPhoto, photos*`). Eventos `maintenance_request.created|updated`; aviso
  `maintenance.requested`. Documentos `ownerType=MAINTENANCE_REQUEST`.
  **Pago pelo cliente** (1.69.0): o item traz `maintenance.paidByCustomer` e `maintenance.reimbursement{id,status,amount}`
  (ele cobra de nós, não o contrário). `POST /me/rentals/:id/maintenances` aceita `maintenanceRequestId` (pedido ABERTO
  dele nesta locação: fecha ligado à manutenção que ele pagou) e `POST /reimbursements/:id/approve` aceita
  `maintenanceRequestId` (fecha com a manutenção aprovada; não vale com `mode: NONE`). Portal: `becameMaintenance` ganhou
  `paidByCustomer` e `reimbursementStatus`.
- `GET /maintenances/analysis?groupBy=&from=&to=&key=` (1.40.0) → a **taxa de manutenção**: `{ dimension, from, to, totals,
  rows[], fleetWide, kmCoverage{vehicles,withKm}, maintenances?[] }`. `groupBy` ∈ vehicle|model|year|owner|customer|rental|
  month|tenure|type|service|provider|payer (sem ele: só `totals`); período `from`/`to` YYYY-MM-DD (padrão: últimos 12 meses,
  até 6 anos). Medidas (totais e cada linha): `count, withoutCost, cost, fleetMonths, costPerVehicleMonth, km, kmCost, kmCount,
  costPerKm, revenue, revenueShare` (% com 1 casa; null sem denominador). Linha: `key, label, detail, link{kind:vehicle|customer|
  rental, id}|null`. Conta dia a dia por veículo (`core/analytics/maintenance-analysis.ts`): manutenção sem locação vai para a
  locação que rodava no dia; `key=none` = sem locação/oficina/serviço; km entre duas leituras do odômetro é espalhado pelos dias;
  receita = cobranças recebidas das locações, sem caução. Em type/service/provider/payer (`fleetWide`) o denominador é a frota
  inteira; no serviço o custo é dividido entre os serviços da manutenção. `key=<linha>` devolve também `maintenances[]`
  `{ id, performedAt, vehicleLabel, plate, type, services, cost, provider, description, payer, rentalCode, customerName }`.
- `GET /inspections?q=&type=&performedBy=&vehicleId=&rentalId=`
- `GET /inspections/:id` → `{ …, performedByName, vehicle{id,plate,label}, rental{id,code,customer{id,name}}|null,
  photos[{key,label,document|null}], checks[{key,label,ok,note}] }`
- `GET /dashboard` → `{ analytics, delinquency, funnel, birthdays, balances{asaas,bank,consolidated}, maintenanceRate{from,to,totals,kmCoverage} }` (`maintenanceRate` = totais de `/maintenances/analysis` nos últimos 12 meses, 1.40.0)
  (saldo indisponível = `null`, nunca 0)

### Financeiro (leitura + anotação do extrato — cobrança/baixa/NF chegam no bloco B)

- `GET /finance/balances` → `{ asaas, bank, consolidated }` (null = indisponível; mesma regra do `/dashboard`)
- `GET /finance/delinquency` → `DelinquencyStats` (o mesmo objeto de `/dashboard.delinquency`)
- `GET /finance/to-collect` → `{ total, count, days: [{ dueDate (yyyy-mm-dd), daysLate, total, items: [{ id,
  purpose, label, method, status, channel, dueDate, amounts, customer{id,name}|null, rental{id,code}|null }] }] }`
  — vence hoje + vencido em aberto, hoje no topo, o atraso mais antigo no fim ("hoje" de Brasília)
- `GET /finance/statement?start=&end=&source=ASAAS|INTER|ALL&page=&pageSize=` → lista paginada de
  `StatementLine` + `source` + `typeLabel` (PT, com fallback; null sem tipo) (`date` yyyy-mm-dd, `amount` com sinal, `counterparty`, `note`, `suggestion`,
  `internal`, `internalSuggested`, `balance`), mais `period` e `sources: [{ source, totals{inflow, outflow,
  net, internalIn, internalOut, internalCount}, truncated, error }]`. Padrão: últimos 30 dias. Origem fora do ar
  vem em `error` sem anular a outra; `truncated` = total parcial.
- `PATCH /finance/statement/annotation` `{ source (ASAAS|INTER), transactionKey, note?, internal?, date?, amount?,
  originalDescription? }` → 204. Anotação NOSSA de uma linha, casada por `transactionKey` (= `key` da linha). `note`:
  a nossa descrição (`""` apaga; ≤ 500). `internal`: true/false = transferência entre as nossas contas (sai dos
  totais, vai à parte) — independente da nota. Mande ao menos um dos dois (senão 422). `date`/`amount`/
  `originalDescription`: o snapshot da linha, como o GET devolveu (auditoria). O extrato continua read-through.
- `GET /debts?vehicleId=&page=&pageSize=` → `{ summary{borrowed, interest, total, paid, outstanding, count, openCount,
  overdueCount, overdueAmount} (de TODAS as dívidas, não da página nem do filtro), total, page, pageSize, items: [{ id, lenders[], lendersLabel, kind, vehicleId, countsAsCost,
  principal, interest*, borrowedAt, dueDate, installments, nextDueDate, overdue, status{label, variant},
  monthlyCost, remainingInstallments, balance{…}, createdAt }] }` — `status` é o selo da gestão
- `GET /debts/:id` → item + `notes, createdByName, vehicle{id,plate,label}|null, plan[{number, dueDate, amount,
  paid, due (o que falta na parcela), status: PAID|PARTIAL|OVERDUE|OPEN}], payments[{id, amount, surcharge, discount, barcode, paidAt, notes,
  createdAt, documents[]}], documents[]`
- `POST /debts` `{ lenders[{type (CUSTOMER|SUPPLIER|USER|OTHER), customerId?|supplierId?|userId? (do cadastro) | name?
  (OTHER)}], kind (LOAN|FINANCING|OTHER), vehicleId?, countsAsCost, principal, interestPercent?, interestPeriod
  (TOTAL|MONTHLY|YEARLY), interestMode (SIMPLE|COMPOUND), interestBase (PRINCIPAL|OUTSTANDING), borrowedAt, dueDate?,
  installments, notes? }` → 201 detalhe (`GET /debts/:id`). O que NÓS pegamos emprestado — nenhum gateway é tocado.
  O nome do credor cadastrado vem do cadastro; credor repetido → 422; parcelar ou `countsAsCost` exige `dueDate`.
  Anexos: `POST /documents` `ownerType=DEBT`.
- `PUT /debts/:id` (mesmo corpo; substitui, credores inclusive) → detalhe. Total abaixo do já pago → 422.
- `DELETE /debts/:id` → 204 (leva os pagamentos e TODOS os anexos, dela e deles).
- `POST /debts/:id/payments` **IK** `{ amount, paidAt, surcharge?, discount?, barcode?, notes? }` → 201 `{ paymentId,
  debt (detalhe) }`. Lançamento do livro-razão: `amount` = o que saiu do caixa; `surcharge` = a parte que foi
  multa/juros (não abate); `discount` = abate sem ter saído. Abater mais do que falta → 422 `fields.amount`; dívida
  quitada → 409; boleto (linha digitável ou código de barras) já pago em QUALQUER dívida → 409 `fields.barcode`.
  Comprovantes: `POST /documents` `ownerType=DEBT_PAYMENT` com o `paymentId`.
- `DELETE /debt-payments/:id` → detalhe da dívida (o saldo volta; comprovantes vão junto). Não há "editar
  pagamento" — como na gestão, exclua e lance de novo.
- **Débitos do cliente** (o que o CLIENTE nos deve; abatidos pela parte de débito da diária + pagamentos diretos —
  pago é DERIVADO). Toda escrita responde a visão abaixo.
  - `GET /customers/:id/debts` → `{ customerId, totalBalance, weeklyShare, items[{ id, origin, description, amount,
    incurredAt, startsAt, notes, paidFromRent, paidDirect, balance, settledAt, payments[{id, amount, paidAt, notes}],
    documents[] }] }`.
  - `POST /customers/:id/debts` `{ origin (CLAIM|DAMAGES|TRAFFIC_FINE|SETTLEMENT|OTHER), description?, amount,
    incurredAt, startsAt, notes? }` → 201. Anexos (o cliente lê): `POST /documents` `ownerType=CUSTOMER_DEBT`.
  - `PUT /customer-debts/:id` (mesmo corpo; valor abaixo do já pago → 422) · `DELETE /customer-debts/:id` (+ anexos).
  - `POST /customer-debts/:id/payments` **IK** `{ amount, paidAt, notes? }` → 201 (pagamento direto; mais do que falta
    → 422 `fields.amount`) · `DELETE /customer-debt-payments/:id`.

### Reembolsos e fornecedores

- `GET /reimbursements` → `{ pending: [R], toPay: [R], history: [R], missingItems }`. `pending` = Aguardando análise;
  `toPay` = APPROVED sem `transferId` (aprovado, aguardando o pix feito por fora); `history` = o resto. R = `{ id,
  status, amount, reason, staffNote, customer{id,name}, rental{id,code}|null, vehicle{id,plate}|null (o da locação),
  destination{pixKey, pixKeyType, ownerName, validated}, maintenance{id,type,performedAt,cost,description,services[],
  provider,mileage,documents[]}|null, documents[], transferId, approvedAt, approvedByName, notMaintenanceReason,
  reviewedAt, paidAt, paidAmount, paidNote, createdAt }`. `missingItems: [{code, label}]` = o checklist da recusa.
- `GET /reimbursements/:id/maintenance-candidates` → `{ vehicle{id,plate}|null, candidates: [{ id, performedAt, type,
  services, cost, provider, description, mileage, rentalCode, match: "exact"|"close"|null }] }` — manutenções do
  veículo do pedido em ±45 dias, sem outro pedido vivo, as prováveis primeiro (exact = mesmo valor; close = até 7 dias).
- `POST /reimbursements/:id/approve` `{ link }` → `{ id, status: "APPROVED", maintenanceId, notMaintenanceReason,
  approvedAt, createdMaintenanceId, copiedFiles }`. **Não move dinheiro.** O vínculo é OBRIGATÓRIO, um de:
  `{mode:"EXISTING", maintenanceId}` (mesmo veículo, sem outro pedido vivo) · `{mode:"NEW", maintenance:{vehicleId?
  (só sem locação), type, performedAt, services[], serviceDetails?, mileage?, cost? (padrão = valor pedido), provider?,
  description?}}` (cria a manutenção na locação do pedido e COPIA os anexos do pedido para ela) · `{mode:"NONE",
  reason}` ("Não é manutenção"). Só PENDING (senão 422). **`paid` opcional** (2026-12-09) `{ paidAt (YYYY-MM-DD),
  paidAmount, note? }` = "Já paguei por fora": aprova E registra o pagamento na mesma gravação (`status: "PAID"`, a
  resposta traz `paidAt`/`paidAmount`); valor/data inválidos dão 422 antes de gravar qualquer coisa (nem a manutenção
  nova). Substitui o par approve + paid do webapp, que podia deixar aprovado sem o pagamento.
- `POST /reimbursements/:id/paid` `{ paidAt (YYYY-MM-DD), paidAmount, note? }` → `{ id, status: "PAID", paidAt,
  paidAmount, paidNote, reviewedAt }`. **Registro** de reembolso pago POR FORA (pix no Asaas/banco à mão) — nada sai
  daqui. Só APPROVED sem transferência (aprovar antes) ou FAILED (senão **409**). O valor pode diferir do pedido.
  Comprovante: `POST /documents` com `ownerType=REIMBURSEMENT`, `ownerId` = id do pedido.
- `POST /reimbursements/:id/reject` `{ missing?: code[], note? }` → `{ id, status: "REJECTED", staffNote, reviewedAt }`.
  `staffNote` = "Faltou: Recibo, Nota fiscal — <note>" (o cliente vê e pode pedir de novo). PENDING ou APPROVED ainda
  não pago (senão 422); código desconhecido → 422 `fields.missing`; nada informado → 422 `fields.note`.
- `GET /suppliers?scope=COMPANY|VEHICLE&active=true|false&q=&page=&pageSize=` → lista paginada `{ items: [{ id, name,
  scope, monthlyAmount, active, billing, dueDay, startsOn, endsOn, vehicleCount, currentMonthly, createdAt }], total,
  page, pageSize }`. `currentMonthly` = o peso real do custo por mês (COMPANY: o valor; VEHICLE: a soma dos vínculos
  ativos — o `monthlyAmount` do VEHICLE é só o valor sugerido ao vincular).
- `GET /suppliers/:id` → + `updatedAt, vehicles[{linkId, vehicle{id,plate,label}, monthlyAmount (o valor
  POR veículo, o que conta), active}], vehiclesMonthlyTotal, documents[]`
- `POST /suppliers` `{ name, scope (COMPANY|VEHICLE), monthlyAmount, active? (true), billing? (SINGLE|PER_VEHICLE,
  padrão SINGLE; COMPANY é sempre SINGLE), dueDay? (1–31 ou null; mês curto vence no último dia), startsOn?
  ("YYYY-MM": desde quando o custo existe — é dele que os meses começam; null = o mês do cadastro), endsOn?
  ("YYYY-MM": vale até; depois disso some da conta do mês, do Painel e da projeção) }` → 201 + detalhe.
  `PUT /suppliers/:id` (mesmo corpo; **campo ausente mantém o valor**) → detalhe; trocar o `scope` de um custo com
  meses lançados → 422 `fields.scope`; `endsOn` antes de `startsOn` → 422 `fields.endsOn`. `DELETE /suppliers/:id` →
  204 (vínculos e documentos vão junto; dívida que tinha o fornecedor como credor guarda o nome); com meses lançados
  → 409 (inativar ou definir `endsOn`).
- `GET /suppliers/:id/months` → `{ items: [{ month, items[MonthItem], totals }] }`, do mais novo ao mais antigo: todo
  mês do custo, do `startsOn` (ou do lançamento mais antigo) até o mês atual (ou o `endsOn`). Para registrar um mês
  antes do começo, `POST /expenses` com esse mês — ele passa a aparecer.
- `PUT /suppliers/:id/vehicles/:vehicleId` `{ monthlyAmount }` → detalhe: vincula o veículo ou atualiza o valor
  dele (é esse valor por veículo que conta na projeção). `DELETE` na mesma rota → detalhe (desvincula; idempotente).
  Só fornecedor VEHICLE (COMPANY → 422).
- `POST /suppliers/:id/propagate` `{ monthlyAmount, vehicleIds? }` → detalhe. Aplica o valor aos veículos VINCULADOS
  informados, ou a todos sem `vehicleIds`. Id não vinculado → 422 `fields.vehicleIds`.

### Moeda, forma de pagamento e cartões (2026-11-10)

O caixa é sempre em real. Um custo fixo (e a despesa avulsa) pode estar em **USD ou EUR**: as telas e a projeção
convertem pela **cotação do dia** (PTAX do Banco Central, venda; AwesomeAPI de reserva; guardada em `exchange_rates`,
renovada quando passa de 6 h; sem conexão vale a última) **× (1 + acréscimo do cartão)** quando é pago com cartão. O
lançamento guarda o **R$ que saiu de fato** — o mês pago não muda quando o dólar varia. Conta pura em
`core/exchange-rates/fx.ts` (com teste).
- Custo fixo: `POST/PUT /suppliers` ganharam `currency` (BRL|USD|EUR, padrão BRL), `paymentMethod` (PIX|BOLETO|
  CREDIT_CARD|DEBIT_CARD|AUTO_DEBIT|TRANSFER|CASH|null) e `paymentCardId` (só com cartão; nos outros vira null). Campo
  ausente mantém o valor. `monthlyAmount` e o valor dos vínculos ficam na moeda do custo. A resposta (lista e detalhe)
  traz `currency`, `monthlyAmountBrl`, `conversion {currency, rate, quotedAt, source, surchargePercent} | null` (null
  em BRL), `paymentMethod`, `paymentCard {id, label, holderType, holderName} | null`; a lista + `currentMonthlyBrl`; o
  detalhe + `vehicles[].monthlyAmountBrl` e `vehiclesMonthlyTotalBrl`. `…Brl` null = moeda ainda sem cotação.
  `GET /vehicles/:id` → `suppliers[].currency` e `monthlyAmountBrl`.
- `MonthItem` (`/expenses/month`, `/suppliers/:id/months`) ganhou `currency`, `expectedForeign` (o previsto na moeda;
  null em BRL), `conversion`, `paymentMethod`, `paymentCard` (do lançamento, senão do custo); `expected` é **sempre em
  R$**. `expense` ganhou `foreignAmount` e `exchangeRate` (R$ por unidade que saiu: `amount ÷ foreignAmount`).
- `POST/PUT /expenses` ganharam `paymentMethod`, `paymentCardId`, `currency` e `foreignAmount` (obrigatório fora do
  BRL, senão 422 `fields.foreignAmount`). `amount` segue sendo o R$. Mês de custo fixo: a moeda é a do custo (o corpo é
  ignorado) e, **sem `paymentMethod` no corpo, vale a forma do custo**; no PUT, sem `paymentMethod`, mantém a
  gravada. A resposta traz `currency, foreignAmount, exchangeRate, paymentMethod, paymentCard`.
- `GET /exchange-rates` → `{items:[{currency, rate, quotedAt, source (BCB_PTAX|AWESOMEAPI), fetchedAt}]}`.
- `GET /exchange-rates/quote?currency=USD|EUR&amount=&paymentMethod=&paymentCardId=` → `{currency, amount,
  conversion | null, brl | null}`: o SPA preenche o "Valor em R$" com isso (a conta fica no servidor).
- **Cartões** (`/payment-cards`, qualquer staff): `GET` → `[{id, name, lastDigits, label ("Nubank •••• 1234"),
  holderType (COMPANY|USER), holder{id, name}|null, foreignSurchargePercent, active, createdAt, updatedAt}]`;
  `POST`/`PUT /:id` `{name, lastDigits? (4 dígitos), holderType, holderUserId? (obrigatório no USER: alguém da
  equipe), foreignSurchargePercent? (IOF + spread, %), active?}`; `DELETE /:id` → 204, ou 409 quando um custo ou
  lançamento usa (inativar). **O número do cartão nunca entra.**

### IA agêntica, MCP e auditoria (2026-11-09)

Detalhe completo, decisões e testes em `docs/handoff-ia-mcp.md`. Resumo:
- `POST /ai/chat` `{mode (contract|proposal), html, history[{role, content}], message, rentalId?, leadId?}` →
  `{reply, html, changed, steps[{tool, title, ok}], actions[{id, tool, title, summary, details, expiresAt}],
  stopReason}`. Ferramentas = as da pessoa (canal chat). `actions` = escritas que a IA PROPÔS (nada gravado):
  `POST /ai/actions/:id/confirm` → `{id, tool, summary, result}` executa (só quem pediu, uma vez, em 10 min, com a
  ferramenta ainda liberada; senão 422); `POST /ai/actions/:id/cancel` → 204. `details` = rótulo → valor, pronto.
- **Desde 2026-11-11**: `mode: "general"` (o assistente em qualquer tela, sem documento: `html` dispensado; `page` = a
  tela, contexto para a IA); `attachmentIds[]` (até 5 por mensagem) e `history[].attachmentIds` (a IA revê os
  anexos da conversa, os 10 mais novos); `draftId` + `version` no contrato (ver "rascunho salvo"); resposta com
  `draft`. Sem texto e com anexos, a mensagem vira "Veja os anexos.".
- **Ao vivo (2026-11-12)**: com `Accept: text/event-stream` a resposta é SSE: `data: {type:"tool", id, tool, title,
  status:"running"|"done", ok?}` a cada ferramenta que começa/termina, e no fim `{type:"result", data: <a resposta de
  sempre>}` ou `{type:"error", status, data: {error}}`. `history[].tools` (títulos das ferramentas daquela resposta,
  só nas do assistente) vira "[Consultei: …]" para a IA: sem isso ela achava que tinha respondido sem consultar.
  Ferramenta `ver_empresa` (dados e documentos da empresa, `sources` com `screen: "company"`, seções `summary` e
  `documents`; cada documento com `link` para `/gestao/documentos/:id`).
- **Guia na tela (2026-11-11)**: a resposta do chat traz `sources[{screen (rental|customer|lead|maintenance|inspection|
  dashboard|finance|plans|contract_draft), id?, section?, params?, label, hint}]` — onde no sistema está cada dado que
  a IA leu (o SPA monta a rota e destaca a seção `data-ai-anchor`: "Mostrar onde vi isso"). Escrita com formulário
  (`cadastrar_cliente`, `criar_locacao_rascunho`) traz em `actions[].form {kind (customer|rental), values, origins}`
  ("Preencher na tela": o SPA abre o formulário e preenche campo a campo, mostrando de onde veio cada dado; as
  ferramentas aceitam `origens`). `POST /ai/actions/:id/fulfilled {recordId}` → `{id, tool, summary, result}`: a
  pessoa salvou pelo formulário; a ação não pode mais ser confirmada e a ferramenta completa o que o form não faz
  (CNH e anexos do cliente). Só quem pediu, só pendente; auditado como `action.fulfilled`.
- `POST /ai/attachments` — multipart (`file`) ou JSON `{filename, data (base64)}` → 201 documento `{id, fileName,
  contentType, size, url, …}`. Imagem (JPG/PNG/WebP, 5 MB) ou PDF (15 MB), conferidos pelos BYTES (HEIC → 422 com
  como resolver); 60/min por pessoa. Fica como `Document` `AI_ATTACHMENT` (dono = quem enviou) até uma ferramenta
  guardá-lo no cliente. O chat manda só os ids: o modelo nunca carrega os bytes (no Anthropic sobem pela Files API
  uma vez por resposta e são apagados lá no fim; OpenAI/Gemini recebem inline).
- `GET /ai/attachments` → `{items[documento]}`: o que a pessoa enviou à IA nos últimos 7 dias e ainda não foi
  guardado (até 30, mais novos primeiro). Página do SPA `/gestao/ia/anexos` ("Enviar documentos para a IA") para quem
  usa a IA por MCP, que não consegue mandar arquivo; a ferramenta `listar_anexos_enviados` devolve a mesma lista com
  os `anexo_id` e o link da página.
- `GET /customers/read-document` → `{enabled}`; `POST /customers/read-document` (multipart `file`: CNH, RG ou
  comprovante de residência) → `{kind (cnh|rg|comprovante|outro), fields{name?, document?, rg?, birthDate?, zip?,
  addressLine?, addressNumber?, complement?, neighborhood?, city?, state?}, license{number, issuedAt,
  validUntil}|null, review[], existingCustomer{id, name}|null}`. Só volta o que confere (CPF com dígito certo, datas
  reais); nada é gravado (o form salva o cliente e, depois, os arquivos em Documentos e a CNH). 20 leituras/10 min.
- Escritas novas (sempre com confirmação, `defaultOff`): `cadastrar_cliente` (dados + CNH + `anexos[{anexo_id, tipo
  cnh|rg|cpf|comprovante-de-residencia|selfie|outro}]`; CPF/e-mail já cadastrados → recusa com o id; não sobe ao
  Asaas), `anexar_documentos_ao_cliente`, `criar_locacao_rascunho` (status DRAFT: não cobra nem tira o veículo).
  Confirmada a ação, o chat devolve o resultado (ids) à conversa. Rascunho de contrato: `abrir_rascunho_contrato`,
  edição com `rascunho_id`, `desfazer_alteracao_rascunho` (chat e MCP).
- Catálogo (`GET /ai/permissions` → `tools[{name, title, description, kind (read|draft|write), channels, defaultOff,
  area, alwaysOn}]`): leitura de todas as áreas (cadastros, financeiro, operação, comercial e painel), rascunho (só
  chat) e escrita leve do CRM (criar lead, atividade, observação, estágio aberto). `defaultOff` = sensível ou escrita:
  desligada até o admin marcar. Papel salvo guarda cada ferramenta ligada/desligada; ferramenta sem linha (nova)
  segue o próprio padrão. `registrar_pergunta_sem_resposta` é `alwaysOn` (todos têm, fora da tela de permissões).
- MCP: escrita em dois passos — a ferramenta devolve `previa` + `token_de_confirmacao` (uso único, 10 min, preso à
  autorização); `confirmar_acao {token}` executa (listada só para quem tem ferramenta de escrita). O token aparece
  como `***` na auditoria.
- `GET /ai/me` → `{mcpUrl, aiEnabled, chatTools, mcpTools, grants}`; `DELETE /ai/grants/:id` (a sua; admin qualquer).
- Só ADMIN: `GET /ai/permissions`, `PUT /ai/permissions/roles/:role {tools}`, `PUT /ai/permissions/users/:userId
  {allow, deny}`, `GET /ai/clients`, `PATCH /ai/clients/:id {blocked}`, `GET /ai/audit?channel&userId&clientId&tool&
  ok&de&ate&page&pageSize`, `GET /ai/audit/:id`, `GET /ai/audit/gaps?de&ate` → `{questions{total, byReason[{reason,
  count}], items[…até 100]}, denied[{tool, count, people[], lastAt}]}` (Lacunas: perguntas que a IA registrou sem
  resposta e ferramentas recusadas por falta de permissão). Métodos novos na auditoria: `gap.report`,
  `action.confirm`, `action.cancel`.
- Consentimento (SPA): `GET /oauth/consent?<query do authorize>` → `{client, tools}`; `POST /oauth/consent {…query,
  decision}` → `{redirectTo}`.
- Fora do `/api/v1` (abertos, CORS `*`): `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-
  resource`, `/api/oauth/{register,authorize,token,revoke}` (OAuth 2.1, PKCE S256, refresh rotativo) e `/api/mcp`
  (Streamable HTTP, Bearer, 120 chamadas/min por autorização).

### Uso da IA (só ADMIN)

- `GET /ai-usage/summary?month=YYYY-MM` (padrão: mês atual em Brasília) → `{ month, totals{calls, costUsd,
  inputTokens, outputTokens, cacheReadTokens, cacheCreationTokens}, bySession[{key, label, calls, costUsd}],
  byModel[… label = provider], byUser[… key = userId, label = nome], months[{month, calls, costUsd}] }` (os 6 últimos,
  do mais antigo). Custos em USD, calculados quando cada chamada foi gravada. AGENT → 403.
- `GET /ai-usage?month=&page=&pageSize=` → `{ items[{id, createdAt, sessionType, originType, originId, userId,
  userName, provider, model, inputTokens, outputTokens, cacheReadTokens, cacheCreationTokens, costUsd, requestId}],
  total, page, pageSize }`, do mais novo. AGENT → 403. Rótulos: `AI_SESSION_TYPE_LABELS`, `AI_USAGE_ORIGIN_LABELS`,
  `AI_PROVIDER_LABELS`.

### Conta do mês (despesas da operação)

Organização, não movimento: o dinheiro sai **por fora**; aqui se registra o que foi pago e o que ainda falta. Qualquer
staff (admin ou agente) lê e escreve. Sem "vencido": só o vencimento, quando se sabe.

- `GET /expenses/month?month=YYYY-MM` (padrão: o mês atual em Brasília) → `{ month, items[MonthItem], totals{expected,
  paid, open}, pendingBefore[{month, count, amount}] }`. `items` vem montado pelo servidor: cada custo fixo ativo entre
  o `startsOn` e o `endsOn` (um item, ou um por veículo vinculado quando `billing=PER_VEHICLE`), as parcelas das
  dívidas com plano que vencem no mês e as avulsas. `totals.expected` = pago + em aberto (o valor lançado vale mais que
  o previsto). `pendingBefore` = meses anteriores com algo em aberto (mais novo primeiro), para não sumirem na virada.
- **MonthItem** `{ key, kind (FIXED|DEBT|ONE_OFF), month, supplier{id, name, scope, billing}?, vehicle{id, plate,
  label}?, debt{id, label, kind, installment, installments}?, description, expected (null = nada previa),
  dueDate?, status (OPEN|PAID|PARTIAL|WAIVED), amount?, surcharge?, covered?, paidAt?, expense{id, notes,
  createdByName, updatedAt, documentCount}? }`. Na parcela de dívida: `amount` = o dinheiro que saiu por ela (COM a
  multa/juros), `surcharge` = a multa/juros dentro dele, `covered` = quanto dela está abatido, `paidAt` = o último
  pagamento que a tocou (os pagamentos se repartem da parcela mais antiga para a frente; a multa fica na primeira
  que o pagamento tocou). Parcela vencida paga em parte = `PARTIAL`. Sem lançamento = `OPEN` com `expense: null`. Lançamento que nenhum item previa (veículo
  desvinculado, custo inativo, mês antes do começo) aparece com `expected: null`. `PARTIAL` só em parcela de dívida;
  parcela se paga em `POST /debts/:id/payments` (o saldo da dívida continua certo).
- `POST /expenses` `{ supplierId?, vehicleId?, month (YYYY-MM), description?, amount, status (OPEN|PAID|WAIVED),
  paidAt? (YYYY-MM-DD; obrigatório com PAID, ignorado nos outros), notes? }` → 201 + lançamento. IK. Custo fixo:
  qualquer mês, passado incluído; `vehicleId` obrigatório quando cobrado por veículo (senão ignorado); mês já lançado
  → 409 `fields.month`. Avulsa (sem `supplierId`): `description` obrigatória, `vehicleId` opcional. Pagamento no
  futuro → 422 `fields.paidAt`.
- **Lançamento** `{ id, supplier{id, name}?, vehicle?, month, description, amount, status, paidAt, notes,
  createdByName, createdAt, updatedAt, documents[] }`. `GET /expenses/:id`. `PUT /expenses/:id` (mesmo corpo) →
  lançamento: no custo fixo, custo/veículo/mês não mudam (ignorados); na avulsa, mudam. `DELETE /expenses/:id` → 204
  (comprovantes vão junto; o mês volta a "Em aberto").
- Comprovantes: `POST /documents` `ownerType=EXPENSE`, `ownerId` = id do lançamento (categorias em
  `/document-categories?ownerType=EXPENSE`). Rótulos: `SUPPLIER_BILLING_LABELS`, `EXPENSE_STATUS_LABELS`,
  `EXPENSE_KIND_LABELS`.

### CRM, usuários, empresa e planos (só leitura)

- `GET /crm/funnel` → `{ byStatus{NEW…LOST: n}, bySource[{source, total, won}], lostReasons[{code, label, count}] }`
  (lead de sandbox nunca conta)
- `GET /crm/leads?q=&status=&source=&test=real|test|all&quality=SUSPECT|ATTENTION|OK|FLAGGED&page=&pageSize=` → lista paginada, mais novo primeiro;
  cada item traz `quality { score 0–100, level OK|ATTENTION|SUSPECT, flags[{code,label,detail,weight,strong}] }`
  (calculada na leitura, `core/crm/lead-quality.ts`); `FLAGGED` = tudo que não é OK. O detalhe traz também
  `technical { entryChannel{code,label}, events[{event,eventLabel,createdAt,ip,network{country,asn,org,kind},
  browser,userAgent,acceptLanguage,visitorId,deviceHash,device,behavior,visit,anonymized}], linked[{id,name,
  phone,status,isTest,createdAt,reasons[],qualityLevel}], networkSource }`.
  Desde 1.98.0 `technical.block { active[{id, kind IP|VISITOR, kindLabel, value, reason, sourceLeadId, expiresAt,
  createdAt}], keys, linkedLeads, linkedKeys }`: o que está bloqueado nos formulários públicos e o que "Bloquear"
  bloquearia (as chaves deste lead; com os ligados, mais `linkedKeys` de `linkedLeads` leads do mesmo aparelho/IP).
- `POST /crm/leads/:id/block {includeLinked?, reason?}` → `{created, detail}`: bloqueia o IP (90 dias) e o navegador
  (`visitorId`) dos envios deste lead — e, com `includeLinked`, dos leads ligados por aparelho/IP (nunca por
  telefone/e-mail). Os leads não mudam. `DELETE /crm/leads/:id/block` → detail (levanta os bloqueios ativos das
  chaves dele, guardando quem). `GET /crm/public-blocks` → `{items[...]}` (todos os ativos).
- **Cliente suspeito e quarentena (1.98.0)**: a varredura (`infra/crm/suspicion-sweep.ts`; depois do cadastro público,
  de bloquear/descartar lead e a cada 30 min) segue cada lead suspeito (nota SUSPECT, bloqueado no site ou descartado
  INVALID) até o que ele trouxe: o cliente que a sessão CRIOU, sem locação, ganha `suspectAt` e os arquivos que ele
  enviou vão para quarentena (`Document.quarantinedAt`); cliente que já existia (CPF digitado) não é marcado, só os
  arquivos daquela sessão. Arquivo em quarentena some de TODA leitura do repositório (telas, `/api/files`, busca,
  Livrinho). `GET /customers/:id` traz `safety {suspect{at,reason,leadId}|null, trustedAt, quarantinedFiles,
  portal{blocked{at,reason}|null, hasRental, allowed}}`; a lista traz `suspect`. `POST /customers/:id/trust` (ADMIN)
  → `{released, safety}` tira a marca e devolve os arquivos (a varredura não volta a marcar).
- **Portal só com locação (1.98.0)**: login e Bearer de cliente exigem ao menos uma locação e acesso não suspenso
  (403 `FORBIDDEN` com a mensagem no login; sessão aberta cai em 401). `POST /customers/:id/portal-block {reason?}`
  suspende (sobe o `tokenVersion`), `DELETE` reativa; ambos → `{safety}`. Carteira pix do cliente (`POST /me/wallet`,
  `/me/wallet/preview` e a ferramenta do WhatsApp) só com locação ATIVA (403).
- `POST /crm/leads/discard {ids[] (até 200), reason: INVALID|DUPLICATE, note?}` → `{discarded, skipped}`: cada lead
  ABERTO vira LOST com o motivo (mesma trilha do "perdido"); ganho/perdido é pulado. Descartados saem de
  `byStatus`/`bySource` do funil, que ganhou `discarded`.
- Formulários públicos (`POST /public/questionnaire`, `…/:token/qualification` JSON; `…/:token/registration` e
  `POST /public/pre-registration` multipart) aceitam `signals` (objeto ou JSON string, `clientSignalsSchema` em
  `public/public-dto.ts`): `visitorId, deviceHash, device{timezone,languages,screen,viewport,pixelRatio,cores,
  memoryGb,touchPoints,platform,model,platformVersion,mobile,connection,gpu,webdriver}, behavior{fillMs,
  firstInteractionMs,pointerMoves,touches,focusChanges,scrollDepth,fields{<campo>:{ms,keys,pastes,autofill,deletes}}},
  visit{firstVisitAt,visits,pagesSeen}`. Inválido = ignorado (nunca barra o envio). O servidor grava junto IP,
  User-Agent, Accept-Language e país/provedor pela base local do DB-IP (`npm run geoip:download`).
  item `{ id, name, phone, email, status, isTest, interest, source (first-touch utm_source ou "direto"),
  campaign, campaignLabel, customerId, reopenedFromId, createdAt }`. `test` padrão `real` (sandbox fora).
- `GET /crm/leads/:id` → item + `desiredModelId, desiredVehicle, notes, lostReasons[{code,label}], lostReason,
  reopenReason, qualification{workApps, appsExperience, appsExperienceLabel, incomeType, incomeTypeLabel,
  wantsOwnVehicle, qualifiedAt}|null, first{utm*, referrer, landing, touchAt}, last{…}, updatedAt,
  interestedPlan{id,name,rate,ratePeriod,durationMonths}|null, questionnaire{step, submittedAt, expiresAt,
  expired, link (só enquanto aberto)}|null, activities[{id,type,note,createdByName,createdAt,documents[]}]
  (mais nova primeiro), proposals[{id,status,rejectionReason,renderedHtml,document|null,createdAt}],
  chain[{id,name,status,lostReasons[],lostReason,reopenReason,createdAt,current}]` — a cadeia de retomadas
  inteira (raiz + cópias), mais antiga primeiro. O `draft` do questionário (cifrado, CPF/RG/endereço) NÃO sai.
- `GET /crm/options` → `{ origins[{key,label}], statuses[] (estágios escolhíveis — sem LOST), activityTypes[] (as do SDR),
  lostReasons[{code,label}], workApps[], appsExperience[{code,label}], incomeTypes[{code,label}] }`
- **Escritas do CRM** — todas devolvem o detalhe do lead (formato do GET /crm/leads/:id), salvo onde dito:
  - `POST /crm/leads` `{ name, phone, email?, desiredModelId?, desiredVehicle?, origin (key de options.origins), note? }`
    → 201. Lead OUTBOUND: a origem vira a atribuição. 422 `fields.name|phone|origin|desiredModelId` (um por vez).
  - `PATCH /crm/leads/:id` `{ notes }` (vazio limpa) · `DELETE /crm/leads/:id` → 204 (com trilha e anexos)
  - `PATCH /crm/leads/:id/status` `{ status }` — estágio do funil (registra na trilha). `LOST` aqui → 422 (use /lost).
  - `POST /crm/leads/:id/lost` `{ reasons: code[] (≥ 1), note? }` — perda com motivos; nunca é desfeita.
  - `POST /crm/leads/:id/reopen` `{ reason }` → **201 + detalhe da CÓPIA nova** (só lead LOST/WON; o original fica
    intacto e entra na `chain`).
  - Lead LOST/WON não muda estágio nem é perdido de novo → 422 ("retome para criar uma nova tentativa").
  - `POST /crm/leads/:id/activities` `{ type (options.activityTypes), note? }` → 201 `{ id, type, note, createdByName,
    createdAt, documents: [] }`. Anexos: `POST /documents` com `ownerType=LEAD_ACTIVITY`, `ownerId=<id da atividade>`.
  - `POST /crm/leads/:id/questionnaire` → detalhe com `questionnaire.link`. Cria o link do questionário público ou
    REUSA o aberto (clicar de novo não invalida o link já enviado).
- `GET /users?q=&role=ADMIN|AGENT&page=&pageSize=` → lista paginada `{ items: [{ id, name, email, role, lastLoginAt,
  pwaFirstUsedAt, pwaLastUsedAt, pwaInstalledAt, createdAt }], total, page, pageSize }`
- `GET /users/:id` → item + `cpf` (só dígitos), `phone`, `extraPhones` (outros números da mesma pessoa, só dígitos: o bot do WhatsApp atende por eles como ela), `birthDate`, `updatedAt` (nunca o hash de senha)
- `POST /users` `{ name, email, cpf, phone?, extraPhones?[] (até 5; telefone que já é de outro usuário → 409 `fields.phone`/`fields.extraPhones`), birthDate?, password (≥ 8), role (ADMIN|AGENT) }` → 201 + detalhe. Só ADMIN (403).
  E-mail repetido → 409 `fields.email`.
- `PUT /users/:id` `{ name, email, cpf, phone?, extraPhones?[] (só ADMIN grava; ausente = mantém), birthDate?, role }` → detalhe. ADMIN edita qualquer um; AGENT só a si (403) e o
  `role` dele é IGNORADO (mantém o atual — sem autopromoção).
- `PUT /users/:id/password` `{ currentPassword, newPassword (≥ 8) }`. A própria: confirma com a senha atual → **200
  `{ token }`** (os tokens anteriores dela morrem; troque o guardado por este). ADMIN trocando a de outro confirma com
  a senha DELE → 204 (os tokens do outro morrem). AGENT em outro → 403. Senha atual errada → 422
  `fields.currentPassword`.
- `DELETE /users/:id` → 204. ADMIN exclui qualquer um; AGENT só a si (403). Excluir a si derruba o token na hora.
  O ÚNICO administrador não pode ser excluído (422 — regra só do v1, a gestão não barra).
- `GET /company` → `{ id, slug, document (CNPJ), legalName, tradeName, representative, email, phone, whatsapp,
  address{line,number,complement,neighborhood,city,state,zip}, createdAt, updatedAt, documents[],
  integrations[{provider, label, configured, active}] }` — nunca o `config` (segredos)
- `GET /plans?active=true|false` → `{ items: [{ id, name, slug, description, rate, ratePeriod, durationMonths,
  renewable, noFidelity, ownershipAtEnd, highlights[], active, sortOrder, createdAt, updatedAt }] }`
  (ordem da gestão) · `GET /plans/:id`
- `POST /plans` `{ name, description?, rate, ratePeriod, durationMonths? (null = sem prazo), renewable?, noFidelity?,
  ownershipAtEnd?, highlights?[] (vazios descartados), active? (true), sortOrder? (0) }` → 201 + plano. `PUT /plans/:id`
  (substitui) → plano. `DELETE /plans/:id` → 204 (lead que escolheu perde a referência — prefira `active:false`).
  Mudar plano muda o que o questionário público mostra, sem deploy.

### Modelos e documentos (só leitura)

- `GET /contract-templates` → `{ items: [{ id, name, slug, version, active, createdAt, updatedAt }] }`
- `GET /contract-templates/:id` → item + `bodyHtml` (cru, com `{{vars}}` e o slot `{{{caucaoClause}}}`) e
  `caucaoClauses` (`{ FIXED|WEEKLY|INSTALLMENTS: html }`) — HTML cru: sanitize antes de renderizar
- `POST /contract-templates` `{ name, bodyHtml, caucaoClauses{FIXED, WEEKLY, INSTALLMENTS} (ausente = ""), active? }` →
  201 + detalhe (version 1). Nome repetido → 409 `fields.name`. `PUT /contract-templates/:id` (substitui) → detalhe;
  **todo save sobe a `version`** (contrato já emitido guarda o próprio snapshot). `DELETE` → 204.
- `GET /contract-templates/variables` → o catálogo de variáveis do editor (`VariableCatalogDto` de
  `core/contracts/variable-catalog.types.ts`: `groups[{key, label, variables[], rawVariables[]}], slots[]`), o mesmo da
  gestão — para o "inserir variável".
- `GET /inspection-requirements` → `{ policy{fullEveryDays, kmEveryDays, kmEveryKm, kmOnMaintenance},
  types: [{ type{id,name,slug}, photos[], readings[], checks[] }] }`, requisito = `{ id, key, label, required,
  position }` em ordem de `position` (o km é embutido em toda vistoria, não aparece como requisito)
- `GET /document-categories?ownerType=` → `{ items: [{ id, name, slug }] }` (as espécies daquele dono). Vale para
  todo `ownerType` do `POST /documents`, inclusive `RENTAL` e `DEBT_PAYMENT` (Comprovante/Recibo/Nota Fiscal/Outro —
  comprovante de pagamento de dívida: `ownerId` = id do pagamento; anexar não cria nem edita o pagamento)
- `POST /documents` (multipart/form-data: `ownerType`, `ownerId`, `categoryId?`, `file`) → 201 + Documento + `ownerType,
  ownerId`. **Um arquivo por request** (como a gestão). Dono inexistente → 422 `fields.ownerId`; sem arquivo → 422
  `fields.file`; tipo/tamanho (15 MB; PDF, imagens, office) → 422; categoria de outro dono → 422.
  **Áudio** (1.41.0) vale em qualquer dono: `.ogg`/`.opus` (WhatsApp), `.m4a`, `.mp3`, `.wav`, `.webm`, `.amr` — o servidor
  converte para **MP3** com o ffmpeg (o Safari não toca Ogg) e guarda o `.mp3` (`contentType: audio/mpeg`); sem ffmpeg, fica
  como veio. O mesmo vale ao trocar o arquivo (`PATCH`).

### Notas (1.41.0)

Notas internas da equipe, polimórficas (`Note`: `ownerType` RENTAL|CUSTOMER + `ownerId`). **Só staff**: o cliente nunca vê.
Arquivos = Documento com `ownerType=NOTE`, `ownerId` = id da nota (o `/api/files` nega ao cliente).

- `GET /notes?ownerType=&ownerId=&related=0|1` → `{ items }`, mais recentes primeiro. `related` (padrão 1) traz as notas dos
  registros ligados: no CUSTOMER, as de cada locação dele. Item: `{ id, ownerType, ownerId, origin{type,id,label}, title|null,
  body, author{id,name}, editedAt|null, createdAt, canEdit, documents[] }` (`canEdit` = quem escreveu ou ADMIN).
- `POST /notes` (multipart: `ownerType`, `ownerId`, `title?`, `body?`, `files` repetível) → 201 + nota. Precisa de título,
  texto ou arquivo (422 `fields.body`); título até 160, texto até 100.000. Arquivo que falha desfaz a nota inteira. Mais
  arquivos depois: `POST /documents` com `ownerType=NOTE`.
- `GET /notes/:id` → a nota (o mesmo item da lista; 404 se não existe). O texto é **Markdown** (até 100.000 caracteres;
  o webapp mostra ~120 no card e o resto na tela da nota).
- `PUT /notes/:id` `{ title?, body? }` → nota (marca `editedAt`). `DELETE /notes/:id` → 204 (+ arquivos). Os dois só para
  quem escreveu ou ADMIN (senão 403). Excluir a locação/o cliente apaga as notas dele.
- IA/MCP: `notas` (leitura; do cliente vêm as das locações) e `anotar` (escrita com prévia e confirmação, aceita `anexo_ids`
  dos arquivos mandados no chat). `ver_locacao` traz as notas da locação.
- `GET /documents/:id` → `{...Documento, ownerType, ownerId}` (staff) — a página que abre um arquivo por link.
- `PATCH /documents/:id` — JSON `{ categoryId?, filename? }` (renomear/recategorizar; `categoryId: null` = sem
  categoria; omitido = mantém) ou multipart com `file` para trocar o arquivo. Trocar o arquivo de documento em
  assinatura → 409. `DELETE /documents/:id` → 204; em assinatura → 409.
- `GET /documents/tree?path=` → o navegador de pastas da gestão: `{ path, breadcrumbs[{label, path|null}],
  folders[{label, count, path}], files[Documento + ownerType, ownerId, signature{requestId,status}|null],
  owner{type,id}|null }`. `path` = segmentos separados por `/` (o `?p=` da página Next): raiz → tipo de dono
  (`veiculos`, `clientes`, `vistorias`…) → dono → categoria (folha, com `files`). Vistorias/manutenções
  aninham veículo → evento (data, mais novo primeiro) → categoria; atividades de lead, lead → atividade →
  categoria. Caminho desconhecido = pasta vazia. Arquivo com `signature` não pode ser excluído.
- `GET /documents/tree?q=` → busca em todos os tipos (nome do arquivo, dono, categoria):
  `{ query, results[{ document, location ("Manutenções › … › Nota Fiscal"), path (pasta que o contém) }] }` (≤ 100)

### Propostas, assinaturas e projeções

- `GET /proposals?status=SENT|ACCEPTED|REJECTED&q=&page=&pageSize=` → lista paginada `{ items: [{ id, status,
  rejectionReason, recipient{name, phone, email}, lead{id, name, status}|null (null = AVULSA, fora do funil),
  vehicle{id, plate, label}|null, document|null, createdAt, updatedAt }], total, page, pageSize }`, mais nova
  primeiro. **Sem** o corte das 200 da tela da gestão (o `total` é o real). `q` busca no nome/telefone/e-mail do
  destinatário.
- `GET /proposals/:id` → item + `template{id, name, version}|null`, `clauses[{key, label}]` (as cláusulas opcionais
  que entraram) e `renderedHtml` (o snapshot congelado, já com os termos; HTML cru: sanitize antes de renderizar).
- `GET /proposal-templates` → `{ items[{id, name, version, clauses[{key, label}]}] }` (os modelos ATIVOS e suas
  cláusulas opcionais).
- `POST /proposals/draft` `{ leadId? | recipient{name, phone?, email?}, templateId, inputs{vehicleId?, rate?,
  ratePeriod?, cautionTotal?, startDate?, notes?}, clauses[] }` → `{ html }` — o HTML mesclado para o editor; nada é
  gravado. Sem lead, `recipient.name` é obrigatório (422 `fields["recipient.name"]`).
- `POST /proposals/personalize` `{ html, instructions, leadId? }` → `{ html }` (tokens e custo em `AiUsage`, staff + lead) (IA reescreve; nada é gravado — volta ao editor;
  falha do assistente → 502).
- `POST /proposals/preview` `{ html }` → `application/pdf` (prévia; nada é gravado).
- `POST /proposals` **IK** `{ (mesmo alvo/termos do draft), html (o editado) }` → 201 item. Emite: snapshot + PDF (do
  lead, ou da própria proposta quando avulsa) + status SENT; com lead, nota na trilha.
- `POST /proposals/:id/accept` → item · `POST /proposals/:id/reject` `{ reason }` → item (sem motivo → 422
  `fields.reason`) — com lead, nota na trilha · `DELETE /proposals/:id` → 204 (o PDF vai junto).
- `POST /proposals/:id/convert-to-lead` `{ name, phone, email? }` → 201 `{ leadId }` (só avulsa; já ligada → 422).

- `GET /signatures?status=DRAFT|SENDING|SENT|SIGNED|REFUSED|CANCELED&q=&page=&pageSize=` → lista paginada `{ items: [{ id,
  name, status, source (SYSTEM|IMPORTED), signerCount, signedCount, document{…, ownerType, ownerId}|null (null = o
  PDF sumiu), deadlineAt, sentAt, signedAt, createdAt, updatedAt }], total, page, pageSize }`, mais novo primeiro.
  A gestão agrupa por status com os rascunhos primeiro (com paginação, filtre por `status` para montar os grupos).
- `GET /signatures/:id` → item + `message, remindInterval, autoClose, provider, blockers[]` (só em DRAFT: o que
  ainda impede o envio) e `signers[{ id, name, email, phone, documentation (CPF), order, role, notify, status
  (PENDING|SIGNED|REFUSED), signedAt, customerId, userId }]`. Nenhum id nem config do provedor sai.
  Toda escrita de assinatura abaixo responde este detalhe (salvo as 204).
- `POST /signatures` `{ documentId (PDF já anexado), name }` → 201 detalhe (DRAFT). Documento com pedido vivo → 409.
- `PUT /signatures/:id` `{ name, message?, deadlineAt? (YYYY-MM-DD → fim do dia), remindInterval, autoClose }` →
  detalhe (só rascunho) · `DELETE /signatures/:id` → 204.
- `PUT /signatures/:id/signers` `{ signers[{name, email, phone?, documentation? (CPF), order?, role, notify
  (EMAIL|WHATSAPP|SMS|NONE), customerId?, userId?}] }` → detalhe. SUBSTITUI a lista; linha em branco é ignorada; erro
  por linha em `signers.<i>.<campo>`.
- `POST /signatures/:id/send` **IK** → detalhe. Único ponto que fala com o Clicksign (cria o envelope e notifica);
  os `blockers` são revalidados no servidor (422).
- `POST /signatures/:id/cancel` → detalhe · `POST /signatures/:id/confirm-signed` → detalhe (assinado no papel/WhatsApp:
  mesmo efeito do webhook — locação SIGNED, cadastro vira cliente, lead ganho) · `POST /signatures/:id/unlink` → 204
  (apaga AQUI, o envelope fica no provedor) · `POST /signatures/:id/signers/:signerId/notify` → 204 ("Reenviar"; só
  enviado → 409).
- Importar envelope assinado fora: `GET /signatures/envelopes?status=&page=&pageSize=` → `{ items[{externalId, name,
  status, createdAt}], hasMore }` (os ainda não vinculados) · `GET /signatures/envelopes/:externalId/documents` →
  `{ items[{id, filename, status}] }` · `POST /signatures/import` `{ externalId, documents[{externalDocumentId,
  documentId}] }` → 201 `{ created: [detalhe] }` (documento a documento; mesmo PDF duas vezes → 422).
- `GET /projections/seed?sim=` → `{ vehicles[{id, label, plate, rented, weeklyRent, supplierMonthly,
  financings[{monthly, remaining}]}], defaults{rent, maint, company, months}, companySuppliersMonthly,
  companyDebtsMonthly, worstVehicle{label, plate, totalCost, months}|null, state, sim, totals }`. `state` =
  `ProjectionState` `{rent, maint, company, months, rows[{id, active, rent, maint, suppliers, finance,
  financeMonths}], extras[{label, qty, active, rent, maint, suppliers, finance, financeMonths}]}` semeado da frota
  real, ou o do `?sim=` (o mesmo link da tela Next; link quebrado cai na semente). `totals` = `projectOperation`
  `{months, real[linha], extra[linha], revenue, maintenance, suppliers, financing, company, costs, profit, margin}`.
  Aluguel é R$/semana; o resto é R$/mês.
- `POST /projections/compute` `{ state }` → `{ state, sim, totals }`. Só conta, nada é salvo: o SPA manda o cenário
  editado e recebe os números + o `sim` compartilhável. **A conta mora no servidor** (`core/projections`), o front
  não a reimplementa. Linha de veículo que saiu da frota é descartada; valor inválido → 422 por campo.
- `GET /projections/report?sim=` → `application/pdf` (inline): o relatório do contador, o mesmo de
  `/api/projections/report`.

### Busca universal — Ctrl+K (2026-11-12, backend 1.6.0)
Sem IA: índice `search_entries` no Postgres (pg_trgm + tsvector 'simple' sobre texto dobrado),
projetado das tabelas reais por `SearchIndexService` (diff por hash; sincroniza ~1,5 s após qualquer
escrita do v1 ou evento de domínio e a cada 5 min no `server.ts`). CPF/RG/CNH/endereço nunca entram.
- `GET /search?q=&types=rental,payment&perGroup=5` → `{ query, patterns: string[], groups: [{ key, label,
  items: [{ type, id, title, subtitle, snippet, target: {type, id}, details: [{label, value}],
  occurredAt }], total }], guide: [{ id, title, text }] }`. `key` = `shortcut` (padrão reconhecido:
  placa, `LOC-`, CPF completo via blind index, telefone, e-mail, valor `130,16`/`R$ 450`, data `22/07`,
  E2E do pix) ou o tipo (`rental`, `payment`, `customer`, `vehicle`, `maintenance`, `customerDebt`,
  `receipt`, `lead`, `proposal`, `document`, `inspection`, `debt`, `expense`, `supplier`, `partner`), na
  ordem do dono (locações › cobranças › clientes › veículos › …). `target` = o que abrir (a cobrança abre a
  locação; a conta do mês abre o mês `YYYY-MM`). `guide` = até 3 seções do manual (só sem `types`).
  `types` desconhecidos são ignorados. Staff.
- `POST /search/reindex` → `{ written, removed, total, ms, pdfs }`: sincroniza já (idempotente). Staff.
  Mesmo efeito: `npm run db:search:rebuild`.
- Texto de PDF (recibo/NF de manutenção, conta, cobrança, dívida, débito de cliente, custo fixo) é extraído
  sem IA (`unpdf`, precisa Node 22) para `document_texts`; números com cara de CPF viram `[cpf]`.
- Ferramenta da IA/MCP: `buscar_tudo` (mesmo serviço).

### Conciliação do pix — sugestões (2026-11-13, backend 1.7.0)
Só SUGESTÃO (decisão do dono): nada é baixado sozinho.
- `GET /reconciliation/suggestions?de=&ate=` (padrão: últimos 15 dias) → `{ period: {start, end}, error,
  suggestions: [{ credit: {key, date, amount, payerName}, customer: {id, name}, confidence: high|medium,
  targets: [ {kind: "receipt", key, rentalId, rentalCode, plate} | {kind: "settle", key, paymentId, rentalId,
  rentalCode, chargeAmount, dueDate, label, channel, exact} ] }] }`. Pix de entrada do Inter (fora os
  internos/da própria empresa) casados pelo NOME do pagador (o Inter mascara o CPF): diária viva → pix
  recebido; senão cobrança em aberto de mesmo valor (mais antiga primeiro) ou, sem valor igual, a mais
  antiga (`exact: false`). Pix já registrado (pix recebido ou baixa no mesmo dia e valor) some. Banco fora
  → `error`. Aceitar = `POST /rentals/:id/rent-receipts` ou `POST /charges/:id/settle`.
- `POST /reconciliation/dismissals {bankKey, targetKey}` → 204: "não é este" (`targetKey` = a `key` do alvo)
  ou "ignorar este pix" (`targetKey: "line"`); o par nunca volta. Idempotente. Staff.
- Ferramenta da IA/MCP: `pix_para_conciliar` (leitura).

### Contrato de parceiro — repasse fixo por moto (2026-11-13, backend 1.8.0)
- Contrato de ADMINISTRAÇÃO ganhou `payoutMode` (`SHARE` = taxa da empresa, padrão / `FIXED` = repasse fixo),
  `fixedPayout` (R$ por moto por mês, proporcional aos dias alugados) e `maintenanceFeePercent` (% do repasse
  retido para manutenção). Em `FIXED` a taxa da empresa é zerada e `fixedPayout` é obrigatório (422
  `fields.fixedPayout`). Valem em `POST /partners/:id/contracts`, `PATCH /partner-contracts/:id`, no DTO do
  contrato e na área do parceiro (`/partner`, propostas). O retrato dos termos só inclui os campos em `FIXED`
  (propostas antigas continuam iguais).
- **Termos prontos para exibir** (2026-12-09): o DTO do contrato na gestão (`/partners/:id`, `/partners/:id/contracts`,
  `/partner-contracts/:id`…) e na área do parceiro (`/partner` → `contracts[]` e `proposals[]`) trazem
  `netFixedPayout` (FIXED: repasse por veículo/mês menos a taxa da empresa, arredondado ao centavo por
  `netFixedPayout` de `core/partners/partner-fixed-terms.ts`; `null` fora do FIXED) e `maintenanceRule` (FIXED: a regra
  da manutenção em palavras — "10% da conta da oficina do mês", "A conta da oficina do mês + 10%", "A empresa paga a
  oficina"; `null` fora do FIXED). O webapp só exibe.
- `POST /partner-contracts/simulate` aceita `payoutMode`, `fixedPayout`, `maintenanceFeePercent` e devolve
  `maintenanceFee`. No FIXED: `partnerGross` = repasse × motos × ocupação; `partnerNet` = isso − taxa de
  manutenção − despesas do parceiro; `adminFee` = receita − repasse + taxa.
- **Manutenção no repasse fixo** (2026-11-13, backend 1.11.0, pedido da Karina): `PartnerContract.maintenanceMode`
  (`COST_SHARE` = o proprietário arca com `maintenanceFeePercent`% do custo REAL da oficina no mês; `COST_PLUS_FEE` = o
  custo + X%), só no FIXED (null nos outros; contratos FIXED antigos viraram COST_SHARE). No FIXED `costs.maintenance`
  é sempre COMPANY (a empresa faz e paga). `simulate` aceita `maintenanceMode` e devolve também `maintenanceCost`,
  `partnerDeductions` (despesas do dono que saem do repasse, sem o IPVA que ele paga direto) e `carryOver` (descontos
  acima do repasse: ele recebe 0 e a diferença vai para o próximo). Ferramentas: `forma_da_manutencao`.
- **Prévia do texto do contrato de parceiro** (2026-11-13, 1.10.0): `POST /partners/:id/contract-text-preview` (o mesmo
  corpo do `POST …/contracts`) → `{html, missing}` — o texto-base para termos AINDA NÃO salvos (aba "Contrato" do "Novo
  contrato"); termos incompletos dão `html: null` + `missing` (nomes do formulário), 200. Não grava nada.
- **Manual** (2026-11-13, backend 1.10.0): `GET /guide` (staff) → `{areas, sections: [{id, area, title, keywords, text}]}`
  — o mesmo `SYSTEM_GUIDE` que o Livrinho (`como_usar_o_sistema`) e o Ctrl+K leem, na ordem dos capítulos
  (`GUIDE_AREAS`), com os endereços já preenchidos; `text` = um passo por linha. Tela "Manual" do webapp.
- **Rascunho vivo** (2026-11-13, backend 1.9.0): `ContractDraft` também tem dono `partnerContractId`.
  `GET /partner-contracts/:id/text-draft` → `{draft, aiEnabled, workable, lockedReason}` (cria do texto-base na 1ª
  vez; salvar/desfazer/recomeçar pelas rotas `/contract-drafts/:id` de sempre; travado — 409 — quando o contrato não
  é rascunho, há proposta aguardando o parceiro ou a versão aceita já foi para assinatura).
  `PUT /partner-contracts/:id/calculator` `{count, rate, period, occupancy, costs}` guarda o cenário da calculadora
  (`calculatorScenario` no DTO; nota de trabalho, não é termo). `POST /partner-contracts/:id/proposals` aceita sem
  `html` (usa o texto do rascunho vivo). **`POST /partner-contracts/:id/send-to-signature`** → 201 `{version,
  signatureRequestId}`: congela a versão como ACEITA pela locadora (combinado por fora) e abre o pedido de
  assinatura. Evento `partner_contract.updated` (staff) quando termos/calculadora mudam (chat, MCP ou tela).
  Ferramenta `ajustar_contrato_de_parceiro` (kind draft: SEM confirmação, só enquanto `workable`): termos,
  calculadora, `incluir_veiculos`, `refazer_texto`; devolve o estado e "quanto o parceiro recebe" no mês.
- **Calcular repasse** (2026-11-30, backend 1.67.0): **`GET /partner-contracts/:id/payout?year=2026&month=11`**
  (padrão: o mês atual em Brasília; qualquer situação — rascunho = simulação com os dados reais; nada é gravado) →
  `{year, month, monthLabel, from, through, daysInMonth, partial, draft, mode, type, vehicles[{vehicleId, label,
  plate, contractDays, paidDays, latePaidDays, unpaidDays, received, gross, fee, maintenanceCost, maintenanceShare,
  net, rentals[{rentalId, code, customerName, rentedDays, paidDays, latePaidDays, paidLaterDays, unpaidDays,
  waivedDays, discountDays, upcomingDays, received, value, periods[{kind (PAID|LATE|PAID_LATER|UNPAID|UPCOMING|
  WAIVED|DISCOUNT), from, through, days, label, text}] (1.67.1: dias seguidos da mesma situação — "Pagos: 14/11 a
  27/11 (14 dias)")}], maintenances[{id, performedAt, cost, payer, payerLabel,
  description, counted}]}], totals{paidDays, latePaidDays, unpaidDays, received, gross, fee, maintenanceCost,
  maintenanceShare, subtotal, carryIn, payout, carryOut}, rule, warnings[], summaryText}`. Conta pura em
  `core/partners/partner-payout.ts` (testada): mês civil; FIXED = valor fixo ÷ dias do mês × dias alugados e pagos
  (razão de dias do aluguel, distribuição "mais antiga primeiro"), menos a taxa e a parte da manutenção que a
  empresa pagou; SHARE = sobre o aluguel RECEBIDO no mês; dia pago em atraso entra no mês do pagamento; dia pago só
  com desconto não conta; saldo negativo vai para o mês seguinte (cadeia desde o início do contrato). Seguro e
  rastreador a cargo do parceiro não entram (aviso). Fatos carregados em `infra/partners/partner-payout-source.ts`.
  Ferramenta `calcular_repasse` (chat e MCP, `defaultOff`).
- **Extrato do parceiro: previsto** (2026-12-10, backend 1.89.0): no documento do mês, `lines[].kind` ganha `FORECAST` (cobrança ainda não vencida, uma linha por cobrança: "Previsto · vence dd/mm"; diária = uma linha; `amount` = o que vai render quando pago, nunca somado em total). `document.closingLabel` ("Fechado em…", "Mês em andamento", "Em aberto"). `/account` → `months[].runningForecast` no mês em andamento. No cálculo, os períodos ganham `FORECAST`, `FORECAST_LATE`, `FORECAST_LATER` e `ref` (vencimento da cobrança / mês do pagamento) e `totals.forecast`; o total a repassar não muda.
- **Extrato do parceiro por cobrança** (2026-12-10, backend 1.90.0): `document.headline` (o mês numa frase). Em `document.vehicles[]`: `rentals[]` = `{ customer, charges[] }`, cada cobrança `{ period, due, amount (aluguel sem multa e juros), situation, tone, payout (repasse NESTE mês, já sem a taxa; null = nada neste mês), forecast, note }`; diárias seguidas na mesma situação viram uma linha. `forecast` = quanto o previsto soma. As linhas de dia (`lines`) ficam para taxa, manutenção, abonados e meses congelados antes desta versão. No cálculo, `PayoutRental.cycles` e `rentals[].charges` (`PayoutChargeLine`); o dinheiro continua contado por dia.
- **Repasse pela regra do caixa** (2026-12-10, backend 1.92.0): no FIXED, o teto do mês = valor fixo ÷ dias do mês × dias alugados (sem abonado nem pago só com desconto); o repasse (`gross`) = aluguel recebido do veículo entre o dia seguinte ao repasse anterior e o dia do repasse do mês (`payoutDay`, 5 sem contrato; o 1º mês desde o início), até o teto + o que faltou nos meses anteriores. Novo `vehicles[].cash` = `{ from, through, cap, capDays, pendingIn, cash, cashForecast, shortfall }`. `rentals[].charges[]` passam a ser as cobranças da janela (pagas nela, vencendo nela ou atrasadas), com `value` = quanto entrou e `forecastValue` = o que falta das que ainda não venceram; no documento, `charges[].payout` = esse valor (coluna "Recebido") e as linhas do veículo trazem Teto / Falta de meses anteriores / Aluguel não recebido (ou recebido). Pago depois do repasse não gera mais ajuste: entra no repasse seguinte. Ajuste agora só por correção de dado (sem `items`).
- **Repasse por dia (contrato) + despesas do parceiro** (2026-12-10, backend 1.93.0 — substitui a regra do caixa): no FIXED, cada dia alugado vale `fixedPayout` ÷ dias do mês dele e entra em UM repasse: o do próprio mês se o aluguel chegou até o dia do repasse (`payoutDay`, 5 sem contrato), senão o repasse cuja janela tem o pagamento. Dia parado, em aberto ou pago só por saldo transferido para débito (`debtOnly`) não rende; desconto dado pela empresa conta como pago; dia de duas locações conta uma vez. `vehicles[].cash` SAIU. `charges[]` voltam a ser por dia, com `byMonth: [{month: "AAAA-MM", days, forecastDays}]` (a nota "15 dias de novembro + 15 de dezembro"). Novos: `vehicles[].expenses[]` (`{id, vehicleId, rentalId, rentalCode, customerName, description, amount, paidAt}`) + `expenseTotal` (sai do `net`) e `totals.expenses`; no documento, uma linha DEDUCT por despesa e `document.expenses[]`; `monthView` devolve `expenseReceipts: [{expenseId, documents}]`. Rotas: `GET|POST /partner-contracts/:id/expenses` (`{vehicleId, rentalId?, description, amount, paidAt: "AAAA-MM-DD", notes?}`; locação tem de ser do veículo; veículo tem de ser do contrato; data não futura nem antes do contrato), `PUT|DELETE /partner-contracts/:id/expenses/:expenseId`; comprovante = `POST /documents` com `ownerType PARTNER_EXPENSE`; parceiro baixa em `GET /partner/contracts/:contractId/expenses/:expenseId/documents/:documentId`. A despesa sai do repasse cuja janela tem `paidAt` (do dia seguinte ao repasse anterior até o dia do repasse). Migrations: `20261210180000_partner_expense_doc_owner` (enum) e `20261210180100_partner_contract_expenses` (tabela). Livrinho/MCP: `despesas_do_parceiro` (leitura) e `lancar_despesa_do_parceiro` (escrita com prévia), desligadas por padrão.
- **Repasse por competência + ajuste detalhado** (2026-12-10, backend 1.91.0): no FIXED, cada dia conta no mês DELE quando pago (antes: no mês do pagamento); a cobrança que vence até o dia do repasse (`payoutDay`, 5 sem contrato) entra no previsto do mês. Mês fechado que mudou depois gera `adjustments[].items[]` (`key` = rentalId|início da cobrança, `customerName`, `code`, `vehicle`, `start`, `end`, `paidAt`, `days`, `amount`; `key: "other"` = o resto) e `document.adjustments[]` = `{ title, rows: [{ customer, period, vehicle, detail, amount }], total }`. Saiu do documento a observação do previsto.
- **Extrato do parceiro + repasse pago** (2026-12-10, backend 1.87.0; sem split, o sistema só REGISTRA o repasse
  feito por fora). Conta pura em `core/partners/partner-account.ts` (testada): todo mês desde o início do contrato
  até o atual; mês terminado sem pagamento = `OPEN` ("Repasse em aberto"), vence no `payoutDay` do mês seguinte;
  pagamentos abatem do mais antigo (FIFO), sobra = crédito. **Congela ao pagar**: registrar um repasse FECHA os meses
  terminados até o de referência (`partner_payout_closings`, retrato do extrato); mudança posterior num mês fechado
  vira `adjustments[{year, month, monthLabel, amount}]` ("Ajuste de <mês>") no primeiro mês em aberto.
  - `GET /partner-contracts/:id/account` → `{contract{id, code, status, type, typeLabel, payoutDay, startDate},
    totals{payout, paid, balance, credit, openMonths, overdueMonths}, firstOpenMonth, months[{key "AAAA-MM", year,
    month, label, status (RUNNING|NO_PAYOUT|OPEN|PARTIAL|PAID), statusLabel, tone (neutral|success|warning|danger),
    payout, runningPayout (só RUNNING: parcial até hoje), paid, missing, dueDate, overdue, closed, closedAt, paidDays,
    vehicles}] (mais novo primeiro), payments[{id, paidAt, amount, reference, referenceLabel, notes, allocations[],
    credit, closedMonths[], documents[]}]}`.
  - `GET /partner-contracts/:id/statement?month=AAAA-MM` (sem `month`: o mês em aberto mais antigo, senão o mês
    corrente) → `{key, previous{key,label}|null, next|null, document, receipts[{paymentId, paidAt, documents[]}],
    summaryText}`. `document` é o extrato pronto para desenhar (o MESMO do PDF; `lib/partner-statement/document.ts`):
    `{audience, company{name, document}, partner{name, document}, contract{code, typeLabel, ruleText}, month{year,
    month, label, periodLabel}, status{code, label, tone, detail}, closed{at}|null, draft, vehicles[{title, plate,
    contractLabel, lines[{kind EARN|DEDUCT|INFO, description, detail, quantity, unitLabel, unitValue, amount (com
    sinal; null em INFO)}], subtotal}], summary[{label, detail, amount, strong}], payments[{paidAt, amount, total,
    notes}], maintenances[{date, vehicle, description, payerLabel|null, amount|null, counted}], notes[], issuedAt}`.
  - `GET /partner-contracts/:id/statement/pdf?month=AAAA-MM` → PDF (inline).
  - `POST /partner-contracts/:id/payouts {month "AAAA-MM", amount, paidAt "AAAA-MM-DD", notes?}` → 201 `{id,
    closedMonths[{year, month}]}`. 422 com valor ≤ 0, data futura, mês antes do contrato ou ainda não terminado.
    Comprovante: `POST /documents` com `ownerType=PARTNER_PAYOUT_PAYMENT`, `ownerId` = id do pagamento.
  - `DELETE /partner-contracts/:id/payouts/:paymentId` → 204 (apaga os comprovantes; os meses que ele fechou
    reabrem). 409 se um mês depois já foi fechado por outro pagamento.
  - **Área do parceiro** (Bearer `partner`, só o próprio contrato não rascunho): `GET /partner/contracts/:id/account`,
    `GET /partner/contracts/:id/statement?month=` (+ `/pdf`) e o comprovante
    `GET /partner/contracts/:id/payouts/:paymentId/documents/:documentId` (arquivo). Mesmo formato, com
    `audience: "partner"`: todas as manutenções, sem `payerLabel` (null), valor só quando saiu do repasse, nada de
    reembolso (nem pedido, nem aviso). Aluguel do cliente sem multa/juros (`paidTowardRent`, teste
    `partner-fine-cap.test.ts`).
  - **Ver como o parceiro** (só ADMIN): `POST /partners/:id/view-as` → `{token, expiresIn (7200), partner{id,
    name}}`. Token `partner` de 2 h, SÓ LEITURA (accept/reject de proposta, senha e perfil → 403 FORBIDDEN) e que
    mostra também contratos DRAFT (prévia, antes da assinatura); vale mesmo se o parceiro ainda não tem acesso.
    `GET /partner` devolve `viewAs: {readOnly, includesDrafts} | null` para o webapp mostrar a faixa.
  - Ferramentas: `conta_do_parceiro` (leitura) e `registrar_repasse_pago` (escrita, com prévia) — `defaultOff`.
- **Repasse fixo no investimento + taxa sobre o repasse** (2026-11-22, backend 1.56.0): `payoutMode: "FIXED"` vale
  também em `type: "INVESTMENT"` (aí `shareBase`/`sharePercent` ficam null); em FIXED, `adminFeePercent` é a taxa da
  empresa SOBRE o repasse (R$ 1.000 com 5% → até R$ 950) e `adminFeeFixed` é sempre null. A simulação devolve
  `payoutFee`. Contratos FIXED antigos (sem taxa) não mudam: o retrato dos termos já levava `adminFeePercent`.
- **Documentos do contrato** (2026-11-22, backend 1.56.0 — caso do Italo): além do contrato, o contrato de parceiro
  tem `instruments` (hoje só `CONTRIBUTION_TERM`, o termo de reconhecimento de aporte e transferência dos bens; no
  investimento e, desde 01/12/2026 / 1.67.0, também na administração — o texto usa ADMINISTRADORA/PROPRIETÁRIO e a
  rescisão do contrato de administração o cita). `GET /partner-contracts/:id/instruments` → `{items[{id, kind, title, allowed, document,
  generatedAt, createdAt}], available[{kind, title}]}`; `POST` `{kind}` → 201 a lista (409 se travado, 422 se não
  couber no tipo); `DELETE /partner-contracts/:id/instruments/:instrumentId` → 204. Texto vivo:
  `GET /partner-contracts/:id/instruments/:instrumentId/text-draft` (mesmo formato do `/text-draft`, o draft traz
  `partnerInstrumentId`; edição pelas rotas `/contract-drafts/:id`), prévia em PDF:
  `POST …/instruments/:instrumentId/document/preview {html}`. A proposta congela cada documento
  (`versions[].attachments[{kind, title, document}]`); na área do parceiro a proposta traz
  `version.attachments[{kind, title}]` e o PDF sai em
  `GET /partner/contracts/:contractId/proposals/:versionId/document?anexo=<kind>`. O pedido de assinatura leva os PDFs
  extras no MESMO envelope (`SignatureRequest.attachedDocumentIds`; o detalhe `GET /signatures/:id` traz
  `attachments[]`); ao assinar, todos ficam marcados. `ajustar_contrato_de_parceiro` ganhou
  `incluir_termo_de_aporte`/`remover_termo_de_aporte` e devolve `documentos[{documento, rascunho_id}]`.
- **Veículo do contrato com valor por recorrência** (2026-11-22, backend 1.58.0): `POST /partner-contracts/:id/vehicles`
  e `PATCH …/vehicles/:linkId` aceitam `offerWeekly` e/ou `offerMonthly` (pelo menos um; diária recusada). O par antigo
  `offerRate` + `offerRatePeriod` ainda é aceito (vira o valor daquela recorrência) e segue no DTO espelhando o mensal,
  senão o semanal; o DTO traz também `offerWeekly`/`offerMonthly` (gestão e área do parceiro). O retrato dos termos só
  ganha os dois quando os dois existem (versões antigas continuam batendo). Administração: titular do veículo pode ser o
  parceiro ou a empresa (1.57.0). No texto, o parceiro do investimento é "PARCEIRO" (era "INVESTIDOR").
- **"Outro termo"** (2026-11-22, backend 1.58.0): `instruments` ganhou o tipo `CUSTOM` (nome livre em `title`, vários por
  contrato, investimento e administração; nomes não se repetem) além do `CONTRIBUTION_TERM` (um por contrato, investimento
  ou administração). `POST /partner-contracts/:id/instruments {kind, title?}` (CUSTOM exige `title`); a lista traz o `title`
  de cada um e `available[{kind, title, needsTitle}]` (CUSTOM sempre disponível). Na área do parceiro, os anexos da
  proposta trazem `index` e o PDF sai em `…/document?anexo=<index>` (`?anexo=<kind>` segue valendo). Livrinho:
  `ajustar_contrato_de_parceiro {incluir_termo: "<nome>"}`.
- Livrinho/MCP: `preparar_contrato_de_parceiro` (escrita, desligada por padrão — liberar em Permissões da IA):
  monta o rascunho a partir da conversa colada, com o cenário da calculadora; "Preencher na tela" usa o form
  kind `partnerContract` (rota `/gestao/parceiros/:id/contratos/novo`).

## Portal (Bearer de cliente)

Recurso de outro cliente responde **404**, igual a inexistente.

- `GET /me/rentals` · `GET /me/rentals/:id` → item de locação + `paymentMethod, paymentWeekday, caution, billingDayLabel`
- `GET /me/rentals/:id/sections` → a página da locação, com a divulgação progressiva aplicada
  (`contracts`, `crlv` só ativa, `charges`, `invoices` a partir da caução, e — a partir de "Ativa" —
  `documents`, `inspections`, `maintenances`, `reimbursements`; sempre `personalDocuments` ("Meus documentos",
  os do cliente); flags `closed`, `financialVisible`,
  `operationalVisible`)
- `GET /me/charges` → `{ items: [{ id, title, methodLabel, dueDate, status, open, amounts, situation, paidAt, meta,
  invoiceUrl, pix{encodedImage,payload,expirationDate,expired,expiresAt}, attachments }] }`. `amounts{amount, principal, surcharge, shortfall, discount, isPaid}` é **o mesmo número
  da gestão** (`/rentals/:id/charges`): com cobrança nossa por trás, multa/juros pela config gravada nela (10%/1% por
  padrão); só cai no número do Asaas sem linha local ou quando ela está defasada (pago × aberto). ⚠️ Cobrança
  antiga criada no Asaas sem multa/juros: o pix/fatura de lá cobra só o principal, então pode ser MENOR que o
  `amount` mostrado.
- `GET /me/profile` → `{ name, email, document (CPF), phone }` (só leitura).
- Cobranças do portal: `paidAt` agora vem também nas cobranças só do Asaas (antes saía null).
- `GET /me/invoices` → só NFs AUTORIZADAS `{ id, number, value, serviceDescription, effectiveDate, pdfUrl, rentalCode }`
- `GET /me/wallet` → chaves pix validadas
- `GET /me/reimbursements` → pedidos, os que pedem ação primeiro (+ `paidAt, paidAmount, paidNote`)

**Escritas do portal.** Locação de outro cliente → 404; locação **encerrada** → **409** ("Locação encerrada —
bloqueado"). Arquivos vão em `multipart/form-data`: a **vistoria** e a **manutenção** mandam tudo num request só (é um
evento; manutenção sem recibo não pode existir); anexos avulsos são **um arquivo por request**. Limites dos
documentos: 15 MB; PDF, imagens, office.

- `PUT /me/password` `{ currentPassword, newPassword (≥ 6) }` → 200 `{ token }` (a atual pode ser o CPF, a senha
  inicial). Revoga os tokens anteriores — troque o guardado. Erradas → 422 `fields.currentPassword|newPassword`.
- `POST /me/wallet/preview` `{ pixKeyType (CPF|CNPJ|EMAIL|PHONE|EVP), pixKey }` → `{ ownerName, bank, ownerDocument
  (mascarado) }` ("vai para: Fulano — Banco X"). Não achou → 422 `fields.pixKey`. Limite: 15 consultas/min por
  cliente, somando com o `POST /me/wallet`.
- `POST /me/wallet` `{ pixKeyType, pixKey, label? }` → 201 `{ id }`. Valida no DICT antes de salvar (chave inexistente
  → 422). A 1ª vira padrão. `PUT /me/wallet/:id/default` → 204 · `DELETE /me/wallet/:id` → 204 (outra vira padrão).
- `POST /me/reimbursements` `{ rentalId, walletMethodId, reason, amount?, maintenanceId? }` → 201 `{ id, status,
  amount }`. Destino re-derivado da carteira (chave validada, nunca digitada). Com `maintenanceId` o valor é
  **travado no custo** dela (`amount` ignorado); um pedido vivo por manutenção (senão 422). Recusado → faça um novo.
- `POST /me/reimbursements/:id/documents` (multipart `file`, `categoryId?` — padrão "Recibo") → 201 Documento. Só
  pedido dele e **PENDING** (depois é registro do staff → 409).
- `POST /me/reimbursements/:id/submit` → 200 `{ id, submitted, documents }`: "envio concluído", chamado depois do
  último recibo. Só então a equipe é avisada ("Reembolso pedido", com os anexos contados); sem ele, o job avisa
  em até ~15 min. Idempotente.
- `GET /me/document-categories?ownerType=MAINTENANCE|REIMBURSEMENT` → `{ items: [{ id, name, slug }] }`.
- `GET /me/rentals/:id/inspections/requirements` → `{ photos[{key, label, required}], checks[...] }` do tipo do veículo.
- `POST /me/rentals/:id/inspections` (multipart: `type` FULL|KM — padrão FULL, `mileage`, `notes?`, um arquivo por
  foto em `photo_<key>`, cada check em `check_<key>` = "true"/"1"/"on" para ok, ausente = não ok) → 201 `{ id }`.
  KM não leva foto/check. Foto obrigatória faltando → 422 (a mensagem lista quais). Leituras extras (`READING`) não
  são coletadas — nem o portal Next coleta.
- `DELETE /me/rentals/:id/inspections/:inspectionId` → 204. Só a que ele fez nessa locação (senão 404).
- `POST /me/rentals/:id/maintenances` (multipart: `description`, `cost`, `performedAt?` YYYY-MM-DD — padrão hoje,
  `files` repetível ≥ 1 = recibo(s), obrigatório) → 201 `{ id }`. Tipo CORRETIVA, recibos na categoria "Recibo".
  Reembolso dela: `POST /me/reimbursements` com `maintenanceId`.
- `POST /me/rentals/:id/maintenances/:maintenanceId/documents` (multipart `categoryId`, `file`) → 201 Documento. Só
  manutenção que ele registrou nessa locação (senão 404).

### Área do parceiro (2026-11-09)

Parceiro = quem tem veículos geridos pela empresa: **investimento** (veículos no nome da empresa; aporte em bens ou dinheiro;
recebe % do faturamento ou do lucro) ou **administração** (veículo no nome do parceiro; a empresa fica com a taxa). Pessoa
ou empresa (`documentType` CPF|CNPJ + `document`, cifrado). Cadastro só pela gestão. Nada aqui move dinheiro.

- **Gestão (equipe: admin e agente):** `GET /partners?q&active&page&pageSize` → itens com `contractCount`,
  `vehicleCount`; `POST /partners {name, tradeName?, documentType, document, email, phone?, pixKey?, notes?, active?}`
  (409 documento/e-mail repetido); `GET|PATCH|DELETE /partners/:id` (GET traz `contracts[…vehicles]`; DELETE só sem
  contratos); `PUT /partners/:id/access {password ≥ 8}` / `DELETE /partners/:id/access` (dá/tira o acesso; encerra
  as sessões dele). Contratos: `POST /partners/:id/contracts {type, contributionType?, contributionAmount?,
  contributionDate?, shareBase?, sharePercent?, adminFeePercent?, adminFeeFixed?, payoutFrequency? (WEEKLY|BIWEEKLY|
  MONTHLY, padrão MONTHLY), payoutDay? (mensal: 1–31), payoutWeekday? (semanal/quinzenal: 0 = domingo), costs?{maintenance,
  insurance, tracker, taxes, fines: COMPANY|PARTNER|RENTER (RENTER só manutenção e multas); padrão empresa e multas
  do locatário}, startDate, endDate?, notes?}` (nasce DRAFT); `GET|PATCH|DELETE /partner-contracts/:id` (PATCH com `status` DRAFT|ACTIVE|ENDED: ACTIVE pede
  veículo, ENDED pede `endDate`; DELETE só rascunho); `POST /partner-contracts/:id/vehicles {vehicleId,
  acquisitionValue?, offerRate, offerRatePeriod (DAILY|WEEKLY|MONTHLY), joinedAt}` (valor e recorrência da locação
  oferecida: obrigatórios) (409 veículo em outro contrato aberto); `PATCH|DELETE
  /partner-contracts/:id/vehicles/:linkId {acquisitionValue?, offerRate, offerRatePeriod, joinedAt, leftAt?}` (DELETE só em rascunho; em contrato
  ativo o veículo sai com `leftAt`).
- **Titular e proprietário do veículo:** `POST|PUT /vehicles` aceitam `titleHolderPartnerId` (em nome de quem está o
  documento) e `ownerPartnerId` (de quem é o veículo); vazio/null = a empresa; campo ausente no PUT mantém o atual.
  Cada veículo vem com `titleHolder` e `owner` (`{partnerId, name}` | null). `GET /vehicles?owner=company|<partnerId>`
  filtra pelo proprietário. Regra: só entra num contrato de parceiro o veículo que é DELE — proprietário = o parceiro;
  titular = a empresa (investimento) ou o parceiro (administração); senão 422 explicando o que ajustar na ficha. Um
  veículo em contrato aberto não pode ter a titularidade editada contra o contrato (422).
- **Proposta versionada (o contrato só vale com o aceite do parceiro):** `GET /partner-contracts/:id/proposals` →
  `{items[{id, number, status (PROPOSED|ACCEPTED|REJECTED|WITHDRAWN|SUPERSEDED), createdAt, decidedAt, decisionNote,
  decidedIp, signatureRequestId, document}], acceptedVersionId, acceptedMatchesTerms}`; `POST
  /partner-contracts/:id/proposals {html}` → 201 versão (congela termos, veículos e o PDF do texto; só rascunho; cada
  veículo precisa da locação oferecida; uma pendente vira WITHDRAWN); `POST …/proposals/:versionId/withdraw` → 204;
  `POST …/proposals/:versionId/signature {acceptByCompany?}` → 201 `{signatureRequestId}` (só a ACEITA, ou a ENVIADA com `acceptByCompany: true`, que vira aceita pela locadora; cria o pedido em rascunho com o
  PDF e o parceiro como signatário — a tela de Assinaturas completa e envia ao Clicksign; 409 se já existe). Mudar um
  termo do rascunho retira a pendente. **Ativar exige a versão aceita idêntica aos termos atuais** (422). Contrato
  ativo: termos travados (só a saída de veículo e o encerramento); veículo novo só em rascunho. Na base lucro
  (investimento), nenhuma despesa é do parceiro (saem antes da divisão; 422 `costs.*`).
- **Documento do contrato (PDF com o assistente de IA):** `GET /partner-contracts/:id/document/draft` → `{html,
  aiEnabled}` (texto-base de investimento ou administração montado com os dados; sem o bloco de assinaturas, que o
  servidor refaz); `POST /partner-contracts/:id/document/preview {html}` → PDF (nada salvo); `POST
  /partner-contracts/:id/document {html}` → 201 `{document, generatedAt}` (PDF anexado ao contrato como Document
  `PARTNER_CONTRACT`; gerar de novo aponta para o novo, o antigo fica; pede veículo no contrato); `GET
  /partner-contracts/:id/document` → `{document | null, generatedAt}`. Chat: `POST /ai/chat {mode:
  "partner_contract", partnerContractId, html, …}` (Uso da IA: `partner_contract_chat`, origem `PARTNER_CONTRACT`).
  Upload manual de documento para `PARTNER_CONTRACT` é recusado (só o gerado).
- **Login:** `POST /auth/partner/login {email, password}` → `{token, user{…, role: "PARTNER", kind: "partner"}}`
  (5 erros = 15 min). `GET /auth/me` devolve `kind: "partner"` e `pwa: null`.
- **Área do parceiro (Bearer de parceiro; equipe e cliente → 401):** `GET /partner` (início: contratos não
  rascunho, veículos, locação atual), `GET /partner/vehicles/:vehicleId` (locações, manutenções e vistorias da janela),
  `GET /partner/rentals/:rentalId` (extrato do aluguel recortado na janela + situação: ciclo de hoje, dias em atraso,
  valor em atraso, último pagamento), `PATCH /partner/profile {phone?, pixKey?}`, `PUT /partner/password
  {currentPassword, newPassword}`. `GET /partner` traz `proposals[{contractId, code, …termos, vehicles, version{id, number, status, createdAt, decidedAt,
  decisionNote}}]` (rascunhos com versão enviada); `POST /partner/contracts/:id/proposals/:versionId/accept` (grava
  data, IP e navegador; 422 se já decidida ou se mudou) e `…/reject {note}` (motivo obrigatório); `GET
  …/proposals/:versionId/document` → o PDF da versão. `GET /partner/rentals/:id/statement?from=&through=&mode=` e `…/statement/pdf` → o extrato do aluguel como o cliente vê (mesmo formato do `/me/rentals/:id/statement`), com o período PRESO à janela do parceiro e SEM os débitos do cliente; `GET /partner/contracts/:id/document` → o PDF do contrato dele (404 sem PDF ou contrato de outro); `GET /partner` traz `hasDocument` em cada contrato. **Regra de visibilidade (servidor):** só o que toca um veículo do parceiro entre a
  entrada dela no contrato e a saída (ou o fim do contrato, ou hoje); outro veículo ou locação fora da janela → 404. Do
  locatário, só o nome (nada de CPF, contato, outras locações ou débitos). O portal do cliente não muda.
- Rótulos: `PARTNER_DOCUMENT_TYPE_LABELS`, `PARTNER_CONTRACT_TYPE_LABELS`, `PARTNER_CONTRACT_STATUS_LABELS`,
  `PARTNER_CONTRIBUTION_TYPE_LABELS`, `PARTNER_SHARE_BASE_LABELS`, `PARTNER_PAYOUT_FREQUENCY_LABELS`,
  `PARTNER_COST_PAYER_LABELS`, `PARTNER_COST_LABELS`.
- Produção: acrescentar `https://app.parceiro.pistalivrelocacoes.com.br` ao `WEBAPP_ORIGIN` (CORS).

### Telas públicas do cliente: quero alugar e questionário (2026-11-09)

Sem Bearer, com CORS, honeypot e limite por IP (429 `RATE_LIMITED`). O SPA mostra em `app.cliente…/quero-alugar`,
**Guarda dos envios (1.98.0, depois da sondagem de 2026-12-22)**: o IP é o do Railway (`X-Real-IP`, senão o ÚLTIMO
salto do `X-Forwarded-For` — o primeiro é forjável). Abrir lead (`POST /public/questionnaire` e
`POST /public/pre-registration`) aceita 3 por IP a cada 10 min e 8 por dia; as etapas, 15/10 min e 60/dia (429
`RATE_LIMITED`). Rede de servidor/VPN (ASN de datacenter) → 403 `NETWORK_NOT_ALLOWED`. IP ou navegador bloqueado pela
equipe → a MESMA resposta de sucesso do honeypot, sem gravar (nas etapas, 410 `QUESTIONNAIRE_UNAVAILABLE`). Com
`TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` no ambiente, os GETs dos formulários trazem `turnstileSiteKey` e a
abertura exige `turnstileToken` (JSON; no pré-cadastro, campo do multipart) — inválido = 403 `HUMAN_CHECK_FAILED`;
Cloudflare fora do ar deixa passar. Quem volta com o mesmo nome + telefone/e-mail continua o lead aberto, mas numa
sessão NOVA que mostra (`firstName`, `defaults`) só o que digitou agora — nunca o cadastro do lead.
`/questionario` e `/questionario/:token`; o Next redireciona (307) os endereços antigos e o `/l/<code>` aponta para
lá (`SPA_CLIENTE_URL`). O link do questionário no CRM também.

- `GET /public/lead-form` → `{companyName, models[{id, label}], turnstileSiteKey}` (modelos em estoque, distintos).
- `POST /public/questionnaire {name, phone, email?, desiredModelId?, desiredVehicle?, ref?, website?, first?, last?, signals?, turnstileToken?}`
  → 201 `{token}` (abre o lead e a sessão; `website` preenchido = robô: 201 `{token: null}` sem gravar). `first`/`last`
  = atribuição `{utmSource, utmMedium, utmCampaign, utmTerm, utmContent, referrer, landing, touchAt}`.
- `GET /public/questionnaire/:token` → `{step: QUALIFICATION|PLANS|REGISTRATION|DONE, firstName, options{workApps,
  appsExperience[], incomeType[], maritalStatus, defaultNationality}, plans[{id, name, description, price, terms,
  highlights, ownershipAtEnd}] (só em PLANS), fleet[{label, mileage}] (só em PLANS), plan (o escolhido), defaults{name,
  email, phone}, whatsappUrl (só em DONE)}`. Token inexistente ou vencido → 410 `QUESTIONNAIRE_UNAVAILABLE`.
- `POST …/:token/qualification {workApps[], appsExperience, incomeType, wantsOwnVehicle}` → 204.
- `POST …/:token/plan {planId}` → 204.
- `POST …/:token/registration` (multipart: os campos do cadastro + `cnhFile` opcional; `birthDate` em `yyyy-mm-dd`)
  → `{whatsappUrl | null}` (cria ou reaproveita o cliente pelo CPF; o Asaas não é tocado).

### Catálogo de veículos (2026-11-09)

Modelo + ano como produto (não a unidade da frota), com imagem. **O veículo nasce do catálogo**: `POST|PUT /vehicles`
recusa (422 em `model`) modelo + ano fora do catálogo ou inativo; no PUT só quando o modelo/ano mudam. A migration
`20261110040000_catalog_from_fleet` pôs no catálogo todo modelo + ano que já estava na frota (sem imagem).

- `GET /catalog` → `{items[{id, modelId, brandName, modelName, year, description, imageSrc, imageSource (upload|link|null),
  imageUrl, active, sortOrder, fleet{units, available, colors[{color, units}], vehicleType} | null}], missing[fleet]}`
  (`missing` = modelo + ano da frota sem item).
- `POST /catalog {modelId? | brand + model (por nome, cria se novo), year, description?, imageUrl? (https), active?,
  sortOrder?}` → 201 (409 se já existe); `PATCH /catalog/:id` (o corpo inteiro); `DELETE /catalog/:id` → 204 (409 se há
  veículo na frota: inativar).
- `PUT /catalog/:id/image` (multipart `file`: PNG, JPG ou WebP, ≤ 8 MB; o upload vence o link) e `DELETE …/image`.
- `GET /public/catalog/:id/image` → a imagem enviada, pública (o `imageSrc` já aponta para ela, com `?v=` por envio).
- **Cores (variantes):** o mesmo modelo + ano em cada pintura, com foto e amostra próprias. Cada item traz `coverSrc` (foto
  da cor padrão, senão a do item, senão a de qualquer cor) e `variants[{id, color, swatch (#rrggbb), isDefault, imageSrc,
  imageSource, imageUrl, units (unidades da frota nessa cor, pelo nome)}]`. `POST /catalog/:id/variants {color, swatch?,
  imageUrl?}` → 201 (a 1ª cor vira padrão; cor repetida → 409); `PATCH|DELETE /catalog/:id/variants/:variantId` (remover
  a padrão passa para a próxima); `POST …/:variantId/default`; `PUT …/:variantId/image` (multipart `file`); `GET
  /public/catalog/:id/variants/:variantId/image`.

### Landing (editor e publicação) (2026-11-10)

A landing de `pistalivrelocacoes.com.br` é montada no editor da gestão (blocos da Puck) e guardada como o JSON do
editor (`Data` = `{root:{props:{title?, description?}}, content:[…], zones?}`; até 1 MB; o servidor só confere que é
objeto com `content` array). Uma página por `slug` (`home`), com rascunho, publicado e todas as publicações guardadas.

- **Gestão (equipe):** `GET /landing` → `{draft, published, draftUpdatedAt, draftUpdatedBy{id,name}|null, publishedAt,
  publishedBy{id,name}|null, hasUnpublishedChanges}` (a página nasce vazia no primeiro acesso; `hasUnpublishedChanges`
  compara rascunho e publicado por JSON estável). `PUT /landing/draft {data}` → o mesmo (422 `fields.data` se não for
  página). `POST /landing/publish` → o mesmo (o rascunho vai para o ar e vira versão; 422 sem rascunho). `GET
  /landing/versions` → `{items[{id, publishedAt, publishedBy}]}` (mais recentes primeiro, até 30). `POST
  /landing/versions/:id/restore` → o mesmo do GET (a versão volta para o RASCUNHO; publicar é outro passo; 404).
- **Público (sem Bearer, limite por IP; `/public/landing` e `GET /` com `Cache-Control: no-cache`, para uma publicação
  aparecer na hora; catálogo e planos `public, max-age=60`):** `GET /public/landing` → `{data |
  null (só o PUBLICADO), publishedAt, company{name, whatsapp | null}}`; `GET /public/catalog` → `{items[{id, brandName,
  modelName, year, description, coverSrc, variants[{id, color, swatch, isDefault, imageSrc}], units, available}]}` (só
  ativos, na ordem do catálogo); `GET /public/plans` → `{items[{id, name, description, rate, ratePeriod,
  durationMonths, renewable, noFidelity, ownershipAtEnd, highlights, price, terms}]}` (só ativos; `price`/`terms`
  formatados no servidor).
- **Entrega na raiz:** `GET /` (Next, `src/app/route.ts`) devolve o `index.html` do SPA (`SPA_LANDING_URL`, padrão
  `https://pistalivre-webapp.vercel.app`) com `<title>`, `description` e `og:*` do PUBLICADO (`root.props.title` e
  `description`; sem publicado: "Pista Livre" e a descrição padrão). Se o SPA não responder em 5 s, 307 para
  `app.cliente…/quero-alugar`. Os arquivos do build vêm por `rewrites` (`/assets/*`, favicons, `logo.webp`, `pwa-*.png`,
  `maskable-icon-512x512.png`, `manifest*.webmanifest`); `/sw.js` não (a landing não registra service worker). O
  redirecionamento antigo de `/` para a gestão saiu; `/api`, `/l/<code>`, webhooks, `/quero-alugar` e `/questionario`
  não mudam. O SPA reconhece o domínio raiz (`IS_LANDING_HOST`) e abre só a landing em `/`, sem service worker.

### Notificações (sininho + push, só gestão — desde 2026-11-14, 1.14.0)

Duas camadas decidem quem recebe: o **ADMIN** define o que cada grupo (ADMIN/AGENT) **pode** receber; cada pessoa
escolhe o que **quer** (tudo ligado por padrão) e se também por push. **Todo push tem registro no sininho** (o
push é só o toque a mais). Tipos (1.15.0: tudo que mexe na operação): dinheiro — `payment.received`, `payment.created`,
`payment.overdue` (1, 3, 7 e 15 dias, uma vez por marco), `reconciliation.suggestion`, `billing.failed`, `invoice.updated`;
operação — `rental.created`, `rental.status`, `vehicle.status`, `customer.created`, `signature.sent`, `contract.signed`,
`signature.canceled`, `reimbursement.requested`, `reimbursement.updated`; comercial — `lead.created`, `lead.documents`;
`daily.digest` (+ `system.test`, do "Enviar teste"). Todos com sininho e push ligados por padrão.

- `GET /notifications?limit=30&before=<iso>` → `{items[{id, type, title, body, url, readAt, createdAt}], unread}`
  (`url` = caminho da tela com o prefixo da área, ex.: `/gestao/reembolsos`; o SPA tira o prefixo no domínio da área).
- `POST /notifications/read {ids?[]}` → `{unread}` (sem ids = todas).
- `GET /notifications/settings` → `{types[{type, group, title, description, allowed, enabled, push}],
  pushPublicKey|null, digestHour, devices}`; `PUT /notifications/settings {types: {<type>: {enabled?, push?}}}`.
- Só ADMIN: `GET /notifications/admin` → `{types[], roles{ADMIN[], AGENT[]}, digestHour}`;
  `PUT /notifications/admin/roles/:role {types[]}`; `PUT /notifications/admin/config {digestHour 0–23}` (Brasília).
- `POST /notifications/push {endpoint, keys{p256dh, auth}}` → 204 (este aparelho recebe push);
  `DELETE /notifications/push {endpoint}` → 204. `POST /notifications/test` → `{devices}`.
- Tempo real: o socket da pessoa entra na sala `user:<id>` e recebe `notification.created` (mesmo formato do item).
- Origem: eventos de domínio (`NotificationRouter`: `reimbursement.created`, `document.signed`, `lead.created`,
  `lead.documents_submitted`, `bank.updated`), o job de aluguel (falha por locação) e o job de 10 em 10 min
  (`notifications.job.ts`: resumo do dia na janela de 4 h após o horário, uma vez por dia; pix para conciliar a cada 30 min).
- Push: Web Push com VAPID (`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT`); sem as chaves, `pushPublicKey` = null
  e só o sininho funciona. Assinatura que o serviço de push devolve 404/410 é apagada sozinha.


## Cobrar o saldo devedor (link público de pagamento) — 1.29.0

- `GET /rentals/:id/payment-links` (staff) → `{balance, charges[] (as que um link novo agruparia), openLink, items[]}`.
- `POST /rentals/:id/payment-links {amount?}` (staff, IK) → 201 o link `{id, url, state, amount, expiresAt, groupedCharges[], …}`; 409 se já há link aberto.
- `POST /payment-links/:id/renew` · `POST /payment-links/:id/cancel` (staff) → o link.
- `GET /public/pay/:token` (sem login) → `{state OPEN|EXPIRED|PAID, firstName, description, amount, expiresAt, pix{payload, encodedImage}, cardOptions[{installments, total, perInstallment, interest}], cardBlocked, paidMethod, paidAt, company{name, whatsapp}}`; 404 inexistente/cancelado.
- `POST /public/pay/:token/card {installments, card{holderName, number, expiryMonth, expiryYear, ccv}, holderInfo{name, email, cpfCnpj, postalCode, addressNumber, phone}}` (sem login, 5/min por IP) → o checkout pago, ou 422 (recusa/validação, `fields` por `card.*`/`holderInfo.*`).
- `GET /settings/card-fees` (staff) → `{bands[{from, to, percent, fixedPerInstallment}], anticipation{single, installments}, asaas{bands, regularBands, promoUntil, anticipation} | null (taxas da conta no Asaas, `GET /myAccount/fees`, cache 10 min), isDefault, example{amount, options[{…, received}]}}` (`received` = o que a empresa recebe depois da taxa real do Asaas, sem antecipação); `PUT` com `{bands[] | null, anticipation?{single, installments} | null}` (antecipação em % a.m., 0–10; ausente = não mexe; 0/null = não embute) → o mesmo corpo. `POST /settings/card-fees/preview {bands?, anticipation?, amount?, passAnticipation?}` → `{amount, options[{…, received, receivedAnticipating}]}` (exemplo sem a antecipação repassada, salvo `passAnticipation`; `receivedAnticipating` = o que sobra se a empresa antecipar, pela taxa real do Asaas): a mesma conta SEM salvar (a tela atualiza enquanto digita; ausente = o salvo; amount padrão 1000; faixa inválida = 422).

## Atendimento do cliente no WhatsApp (estagiário + tela Atendimento) — 1.80.0

O cliente escreve para o mesmo número do bot. A ponte chama `POST /api/v1/ai/chat` assinada (como sempre); quando o telefone não é da equipe e a conversa é privada (`conversation.group === false`), o backend atende como **Estagiário** num atendimento (`SupportTicket`, com protocolo `aaaammdd-nnnn`) em vez de devolver 403. A resposta é `{reply}` ou `{reply: "", silent: true}` (atendimento com a equipe: o bot só guarda a mensagem). O corpo ganhou `messageId` (dedup de reenvio) e `contactName` (nome do perfil). Fotos/PDFs viram documentos `SUPPORT_TICKET` (só equipe) e são copiados para o pedido que geram.

Telas (Bearer da equipe). **Atendimento assumido é privado de quem assumiu**: não aparece para os outros (404) e não pode ser tomado (409).

- `GET /support/tickets?status=open|waiting|human|bot|closed|all&q=&page=&pageSize=` → `{items, total, counts:{waiting,human,bot,closed,open}}`. `bot` = o que o estagiário atendeu sozinho (aberto com ele ou encerrado sem ninguém assumir), visível para toda a equipe; devolver ao estagiário tira o dono do atendimento.
- `GET /support/tickets/:id` → conversa: `messages` (com `attachments`), `events` (com `label`), `rentals`, `previous`.
- `POST /support/tickets/:id/assume` · `/return` · `/close {note?, farewell?}` → o atendimento atualizado. `farewell` (padrão `true`): o estagiário manda a despedida ao cliente; se ela falhar, o encerramento vale e a mensagem fica `FAILED`.
- `POST /support/tickets/:id/messages {text}` → envia pelo número do bot assinada com o primeiro nome (`*Karina, disse:*` + linha em branco; o atendimento guarda o texto sem a assinatura) (`POST /bot/direct-messages` da ponte); falha da ponte = 502 `PROVIDER_ERROR` com a mensagem guardada como `FAILED`. Escrever num atendimento sem dono o assume.
- `GET /support/metrics?period=today|7d|30d` → números da equipe toda (sem quebra por pessoa).
- `POST /support/whatsapp/outbound {chatId, messageId, text}` (assinado pela ponte, `x-acting-phone` = telefone do cliente): alguém digitou no celular do bot; o atendimento passa para a equipe.

Socket: `support.updated {ticketId, status}` só na sala da equipe. Avisos: `support.requested`, `support.assumed`, `support.closed` (sininho, push e grupo conforme a configuração; a migration liga os dois primeiros no grupo).
- **Livrinho encerra o atendimento** (2026-12-11, backend 1.94.0): novo `closeReason` `BOT_DONE` ("Resolvido pelo Livrinho"). Depois de resolver, o Livrinho pergunta "Posso ajudar em mais alguma coisa?"; "não", "obrigado", "só isso" (e 👍 depois da pergunta) → despedida + encerra na hora (sem aviso ao grupo). Sem resposta à pergunta, o job fecha em 30 min (`BOT_IDLE`); demais prazos iguais. `POST /support/tickets/:id/close` já aceitava atendimento com o Livrinho ou aguardando a equipe (o web passa a mostrar o botão nesses estados).
- **km informado pelo cliente** (2026-12-11, backend 1.95.0): `GET /vehicles` e `GET /vehicles/:id` trazem `reportedMileage: {mileage, at, source: "REIMBURSEMENT"|"MAINTENANCE_REQUEST"} | null` — o km mais novo digitado num reembolso PENDING (pela locação) ou pedido de manutenção OPEN, só quando maior que `currentMileage`. Não vira o km do veículo (que segue vindo de vistoria/manutenção) até o pedido virar manutenção.
- **Caixinha do parceiro** (2026-12-11, backend 1.96.0, migration `20261211120000_partner_savings`): `GET /partner-contracts/:id/savings` → `{received, paid, owed, saved, toSave, overSaved, totalSeparated, movements[]}` (só gestão, nunca na área do parceiro). `received` = repasse dos meses terminados + o que o mês em andamento já rendeu (dias pagos, sem previsto); `owed` = received − paid; o repasse pago sai primeiro da caixinha (`movements[].fromBox`/`fromCash`); `toSave` = owed − saved. `POST /partner-contracts/:id/savings {amount, savedAt: "AAAA-MM-DD", notes?}` (201) e `DELETE /partner-contracts/:id/savings/:entryId` devolvem a caixinha atualizada. Só registro: o dinheiro vai por fora.
