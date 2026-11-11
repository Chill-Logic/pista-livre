# Handoff — IA agêntica, MCP com OAuth 2.1, permissões e auditoria

Documento vivo da frente "IA agêntica" (iniciada em 2026-11-09). **Quem assumir: leia inteiro.** Fale com o dono
sempre em português do Brasil.

## O que o dono pediu (decisões dele)

- Chat de IA **ao lado** do editor de contrato e de proposta, com **saudação e sugestões clicáveis** (no lugar da
  caixa "Personalizar com IA"), tool calling, a pessoa itera até a versão que quer. Salvar continua humano.
- **Servidor MCP** para usar o sistema pelos principais clientes (Claude, ChatGPT, Gemini…), por HTTPS.
- **O mais seguro e auditável possível**: OAuth 2.1 com autorização individual (cada pessoa com o próprio login),
  permissão **por usuário e ferramenta** (papel = padrão, admin ajusta pessoa a pessoa), leitura separada de escrita.
- Alcance das ferramentas: **ler tudo + editar só o rascunho**. Nada grava no sistema. Saída de dinheiro: nunca.
- Quem usa o chat: **admin e agente**, com ferramentas por papel.
- **Auditoria de TUDO** no MCP ("não existe dado sigiloso para o admin"): entrada e saída completas, quem, qual app,
  IP, user agent, eventos do OAuth. Exceção deliberada: os segredos (código, tokens, verifier) aparecem como `***`
  na auditoria — guardá-los permitiria se passar pela pessoa.
- Menu lateral: **"Integrações"** (para cada pessoa conectar a própria IA: escolher provedor e ver tutorial de CLI,
  desktop, web e API, com o endereço e o que ela já autorizou) e **"Auditoria"** (só admin).
- O MCP externo **não consome a nossa chave de IA** (o modelo roda na conta da pessoa); só o chat interno e o
  "Personalizar com IA" consomem e aparecem no Uso da IA. MCP tem limite de 120 chamadas/min por autorização.

## Feito (backend `pista-livre`, branch `feat/api-v1-spa`)

- Migration `20261109170000_ai_mcp_oauth` (aplicada no dev, NÃO publicada): `ai_role_grants`, `ai_user_grants`,
  `oauth_clients`, `oauth_grants`, `oauth_codes`, `oauth_tokens`, `ai_audit_logs`.
- `core/ai-tools`: tipos, `AiPermissionService` (`effectiveTools(userId, role, channel)` = padrão do papel ±
  ajustes da pessoa; papel nunca configurado = todas as ferramentas; `overview`, `setRoleTools`,
  `setUserOverrides`, `audit`, `listAudit`, `auditEntry`).
- `lib/ai-tools/catalog.ts`: 13 ferramentas — 8 de leitura (chat + MCP: buscar/ver locação, cliente, veículo,
  planos, modelos de contrato, lead; nunca CPF) e 5 de rascunho (só chat: ler_documento, substituir_trecho,
  inserir_trecho, remover_trecho, reescrever_documento — editam `ctx.document.html`).
- `lib/ai-tools/runner.ts`: `runAiTool` confere permissão, executa e audita entrada/saída completas.
- `core/oauth` + `infra/repositories/prisma-oauth.repository.ts`: servidor de autorização OAuth 2.1 — registro
  dinâmico (RFC 7591; redirect só https ou http loopback), PKCE S256 obrigatório, código de uso único (5 min),
  access 1 h + refresh 30 dias ROTATIVO, só hashes no banco, reuso de código/refresh revoga a autorização.
- Rotas: `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource[/…]`,
  `/api/oauth/{register,authorize,token,revoke}`, `/api/v1/oauth/consent` (GET dados da tela, POST decisão →
  `redirectTo`), `/api/mcp` (Streamable HTTP stateless, JSON, Bearer obrigatório, 401 com `WWW-Authenticate`
  apontando o metadata, rate limit, ferramentas da pessoa no momento).
- `/api/oauth/authorize` manda para a tela de consentimento em `${SPA_GESTAO_URL}/gestao/autorizar-ia` (env nova,
  padrão produção). No dev sem a env, ela cai na produção — para testar a tela local, use a API direto.
- Erros OAuth por formato (`isOAuthError`), nunca `instanceof` (o Next separa os grafos de módulo).
- Testado ponta a ponta no dev com curl (descoberta, registro, PKCE, consentimento, MCP initialize/list/call,
  renovação, detecção de roubo, auditoria).

- **Loop agêntico** (`infra/ai/agent/`): Anthropic (SDK, loop manual com stream+finalMessage, `content` inteiro de
  volta, fallback de recusa), OpenAI (tool_calls) e Gemini (functionCall, `content` intacto). Máx. 10 passos. Cada
  volta grava no `AiUsage` (`contract_chat`/`proposal_chat`).
- **`POST /api/v1/ai/chat`** `{mode, html, history[{role, content}], message, rentalId?, leadId?}` → `{reply, html,
  changed, steps[{tool, title, ok}], stopReason}`. Ferramentas = as da pessoa no canal chat; a mensagem e cada
  ferramenta vão para a auditoria; HTML final passa pelo `sanitizeContractHtml`. **Só testado o caminho sem IA**
  (o dev não tem a integração de IA; a produção tem Anthropic/Haiku configurado pelo dono).
- **Gestão (só ADMIN)**: `GET /ai/permissions` (tools, roles, users com allow/deny/effective), `PUT
  /ai/permissions/roles/:role {tools}`, `PUT /ai/permissions/users/:userId {allow, deny}`, `GET /ai/clients` (apps
  + autorizações), `PATCH /ai/clients/:id {blocked}`, `GET /ai/audit?channel&userId&clientId&tool&ok&de&ate&page&
  pageSize`, `GET /ai/audit/:id`. Qualquer staff: `GET /ai/me` (mcpUrl, aiEnabled, chatTools, mcpTools, grants) e
  `DELETE /ai/grants/:id` (admin qualquer; pessoa só a sua). Mudanças do admin são auditadas (canal `admin`).
- Testado no dev com curl (permissões por papel/pessoa valendo na hora, apps, auditoria). Ajustes de teste
  desfeitos (tabelas de grants vazias = padrão: todas as ferramentas).

## Falta (nesta ordem)

1. **Front** (`pistalivre-webapp`) — ver o CLAUDE.md e o COMECE-AQUI de lá (zero HTML nativo fora de atoms, Row/Col,
   skeleton no formato real, Lista × Tabela, sem subtítulo):
   - **Chat ao lado do editor** (contrato: `organisms/contract-editor`; proposta: `organisms/proposal-composer`) NO
     LUGAR do `AiPersonalizeBox`: painel lateral no desktop (Col lg=4), bottom sheet no celular; saudação + **chips de
     sugestão** (ex.: contrato: "Trocar para plano fidelidade de 30 meses", "Ajustar o valor do aluguel",
     "Acrescentar cláusula de caução parcelada", "Revisar o texto"; proposta: "Destacar o plano de interesse do
     lead", "Deixar mais curta"…); histórico local; cada resposta mostra os passos (ferramentas) e, se `changed`,
     troca o HTML do editor (setHtml + version++) com **Desfazer**. Mostrar o chat só se `/ai/me` →
     `aiEnabled && chatTools.length`.
   - **`/gestao/autorizar-ia`** (consentimento): exige login (RequireAuth já volta para o destino); GET
     `/api/v1/oauth/consent?<query>` mostra app, host do redirect e as ferramentas; Aprovar/Recusar → POST → `window.
     location = redirectTo`. Conferir se o `RealmPrefixRedirect` preserva a query em app.gestao.
   - **Integrações** (item novo no menu lateral, todos): escolher provedor (Claude, ChatGPT, Gemini, outro MCP) e
     tutorial por forma de uso — CLI (Claude Code `claude mcp add --transport http pista-livre <url>`, Gemini CLI,
     Codex CLI), desktop, web (conectores personalizados), API (Messages API `mcp_servers` + `mcp_toolset` com beta
     `mcp-client-2025-11-20`; OpenAI Responses tool `mcp`) — com o endereço `mcpUrl` para copiar, "minhas
     ferramentas" e "meus aplicativos" (revogar). Confirmar os passos de cada cliente na documentação oficial antes
     de escrever.
   - **Auditoria** (item no menu **só admin**; o menu hoje não filtra por papel — criar `adminOnly` no NavItem):
     filtros (canal, pessoa, aplicativo, ferramenta, sucesso, período), tabela/cards, detalhe com entrada e saída
     completas (JSON formatado).
   - **Permissões da IA** (só admin; pode ser aba da Auditoria ou da Integrações): papel × ferramenta (checkbox),
     pessoa × ferramenta (padrão do papel, liberar, tirar), aplicativos (bloquear) e autorizações (revogar).
   - Rótulos novos já vêm do `/labels`: `AI_SESSION_TYPE_LABELS` (contract_chat, proposal_chat).
2. Documentar em `docs/api-v1.md`, CLAUDE.md do backend (modelo de dados) e `pistalivre-webapp/docs/COMECE-AQUI.md`.
3. Publicar só com aval do dono (ele roda o push com `!`; o classificador bloqueia o Claude). Backend antes: há a
   migration `20261109170000_ai_mcp_oauth` e as dependências `@modelcontextprotocol/sdk` e `@anthropic-ai/sdk`.
   Depois de publicar: testar o OAuth com um cliente real (ex.: Claude Code) contra a produção.

## Estado em 2026-11-09 ~13:00 — TUDO PUBLICADO

Backend `fe3fe17` (Railway, `main`) e webapp `c1eb42e` (Vercel) no ar. Conferido em produção: `/.well-known` com
issuer `https://pistalivrelocacoes.com.br`, `/api/mcp` responde 401 com `WWW-Authenticate`, rotas `/ai/*` existem.
O dono está validando em produção (chat no editor ainda não tinha rodado com IA de verdade).

## Próxima etapa (pedido do dono, 2026-11-09): ampliar as ferramentas

"Daria pra ter mais coisa": o dono escolheu **TODAS as áreas em leitura** + **escritas leves com confirmação**.

**Leitura nova** (catálogo `lib/ai-tools/catalog.ts`, canais chat + mcp, recortes pequenos, nunca CPF, reaproveitar os
serviços do container em vez de duplicar regra):
- Financeiro: cobranças (por locação/cliente/situação/período), inadimplência (resumo + quem está em atraso), débitos
  da empresa, contas do mês (`container.expenses.month`), extrato bancário e uso da IA.
- Operação: manutenções, vistorias, custos fixos (lista e por veículo), documentos (só metadados, sem baixar), reembolsos.
- Comercial: funil e busca de leads, propostas (lista e detalhe), assinaturas (situação de cada envelope).
- Painel e projeções: números do painel (`container.analytics.getDashboard`) e a projeção calculada pelo servidor.

**Escritas leves** (novo `kind: "write"`; nada de dinheiro, nunca): criar lead, registrar atividade no lead, anotar
observação no lead (e o que mais for igualmente leve). **Sempre com confirmação**:
- Chat: a ferramenta NÃO executa; devolve uma ação pendente (id curto, TTL ~10 min, guardada no servidor) com o resumo;
  a tela mostra "Confirmar / Cancelar"; `POST /ai/actions/:id/confirm` executa. Tudo auditado (proposta, confirmação,
  execução, recusa).
- MCP: dois passos — a ferramenta devolve a prévia + um token de confirmação (uso único, curto); uma ferramenta
  `confirmar_acao {token}` executa. A descrição manda o modelo pedir o "sim" da pessoa antes. Anotar
  `readOnlyHint: false` / `destructiveHint` nas annotations.

**Padrões seguros** (decidir e implementar): ferramentas sensíveis (extrato, uso da IA) e TODAS as de escrita nascem
**desligadas** (flag no catálogo, ex. `defaultOff`) até o admin ligar. Atenção ao `roleDefault`: hoje papel nunca
configurado = todas; papel configurado = só o que foi marcado — uma ferramenta nova não aparece para papel já
configurado. Resolver (ex.: guardar no papel quais ferramentas existiam quando foi salvo, e ferramenta nova segue o
padrão dela). A tela de Permissões (`ai-role-permissions`) precisa mostrar o tipo "Escrita" e o aviso.

Depois: atualizar o system prompt do chat (`/api/v1/ai/chat`), a instrução do servidor MCP, `docs/api-v1.md`, os
tutoriais se mudar algo, testar no dev com curl/Puppeteer (escritas simuladas) e pedir ao dono para publicar.

### Acréscimo do dono (perguntas reais do comercial)

Perguntas que a equipe já faz: "Qual cliente deu mais prejuízo", "Qual o faturamento", "Quanto temos em caixa",
"Dívidas". Regra: **a IA não soma dinheiro** (erra conta, e dinheiro só no servidor) — então criar ferramentas que
devolvam a resposta JÁ CALCULADA pelo servidor:
- `resumo_financeiro {de, ate}`: faturado, recebido, em aberto, em atraso (no período), reaproveitando o que o
  Financeiro/painel já calculam.
- `saldo_em_caixa`: saldo por conta (Asaas, Inter) — sensível, nasce desligada.
- `resultado_por_cliente {de?, ate?, limite?}`: por cliente, recebido × devido/inadimplente, débitos do cliente,
  custo de manutenções/reembolsos ligados às locações dele → resultado, ordenado do pior ao melhor ("quem deu mais
  prejuízo"). Conta inteira no servidor (core), com testes.
- Débitos da empresa já previstos ("Dívidas"): devolver os totais prontos (`summarizeDebts`), não só a lista.

## Feito na etapa das ferramentas (2026-11-09, tarde) — no ar (backend `0774cd5` ~13:39, webapp `1948229` 13:43; correção do resultado por cliente em `99f6c27`)

- Catálogo dividido em `lib/ai-tools/tools/{registers,finance,operations,commercial,crm-write,draft,gaps}.ts`
  (`shared.ts` = tipos e helpers). 50 ferramentas: 41 de leitura, 5 de rascunho, 4 de escrita. Trio buscar → ver →
  histórico em cada entidade; descrições dizem quando usar e o que chamar depois.
- Financeiro: `resumo_financeiro`, `saldo_em_caixa`*, `buscar_cobrancas`/`ver_cobranca`, `situacao_do_aluguel` (razão
  de dias do extrato → `core/rentals/rent-situation.ts`), `inadimplencia`, `buscar_dividas`/`ver_divida`,
  `contas_do_mes`, `extrato_bancario`*, `uso_da_ia`*, `resultado_por_cliente` (`core/analytics/customer-result.ts`).
  (* = nasce desligada.) Testes: `npx tsx --test src/core/rentals/rent-situation.test.ts
  src/core/analytics/customer-result.test.ts` (12/12).
- Operação: manutenções, vistorias, custos fixos (`ver_custo_fixo` com o histórico de meses), documentos (só
  metadados), reembolsos. Comercial: `funil_crm`, leads + atividades, propostas + histórico, assinaturas + histórico,
  `painel`, `projecao`.
- Escritas (CRM, todas desligadas por padrão): `criar_lead`, `registrar_atividade_lead`, `anotar_no_lead`,
  `mover_estagio_lead` (só estágios abertos). Sempre propõem (`lib/ai-tools/actions.ts`, tabela `ai_pending_actions`);
  chat: botão Confirmar (`/ai/actions/:id/confirm|cancel`); MCP: token + `confirmar_acao`. Uso único atômico
  (PENDING → RUNNING), 10 min, recheca a permissão, tudo auditado.
- Padrões: `defaultOff` (sensíveis e escritas); papel salvo grava todas as ferramentas explicitamente (`granted`), e
  ferramenta nova segue o próprio padrão. A migration `20261109190000_ai_tools_defaults_actions` preserva papéis já
  configurados (as 13 antigas não marcadas viram desligadas explícitas).
- Lacunas: `registrar_pergunta_sem_resposta` (sempre ligada, `gap.report`), instrução no MCP e no chat; `GET
  /ai/audit/gaps`; aba Auditoria › Lacunas no webapp.
- Testado no dev: fluxo de escrita (prévia, token mascarado, outra autorização recusada, reuso recusado, cancelar),
  papel configurado + ferramenta nova, MCP completo por HTTP com OAuth/PKCE e perguntas reais, rotas novas, telas
  (Puppeteer, escritas simuladas). Chat real só na produção (o dev não tem chave de IA).
- `resultado_por_cliente`: `resultado` = recebido − manutenções − reembolsos − aluguel em atraso (quem usa a moto e
  não paga é prejuízo, não zero); `resultado_em_caixa` = só o dinheiro que se moveu; débitos do cliente (sinistro,
  avaria, multa) à parte em `saldo_de_debitos`, fora do resultado (o conserto já entra como manutenção).

## Regra permanente: ferramentas acompanham o backend

Pedido do dono (2026-11-09): conforme o backend cresce, as ferramentas da IA/MCP (`lib/ai-tools/tools/`) precisam
ser atualizadas — toda área nova ganha o trio buscar → ver → histórico (e respostas prontas de total, se houver
dinheiro), com o padrão certo (`defaultOff` para sensível). **Feito:** parceiros ganharam `buscar_parceiros`, `ver_parceiro` e `ver_contrato_de_parceiro` (`tools/partners.ts`,
nascem desligadas) e o chat tem o modo `partner_contract`. **Pendente:** a conta corrente e os repasses (fase 2).

## 2026-11-11 — rascunho salvo, anexos, assistente em todas as telas, cadastro por documentos

Pedido do dono: mandar CNH/comprovante/ficha (imagem ou PDF) e cadastrar cliente + locação pelo agente interno e
pelo MCP; iterar o contrato também pelo MCP; anexar no chat como no Claude (Ctrl+V, arrastar, clipe). Envio para
assinatura segue manual. Tudo na `feat/api-v1-spa` (backend `ae63c82`, `3756608`, `0ca5564`) e no webapp na branch
**`feat/ia-rascunho-anexos`** (worktree `../pistalivre-webapp-ia`; `746ec7d`, `f1207ee`, `daac0f0`) — **nada
publicado**: duas migrations novas (`20261111120000_contract_drafts`, `20261111130000_ai_attachment_owner`).

- **Rascunho do contrato salvo** (`ContractDraft`): editor com salvamento automático, recarga ao vivo
  (`contract_draft.updated`), conflito "Carregar a versão nova / Manter a minha", desfazer e recomeçar do modelo. Chat
  com `draftId`; MCP com `abrir_rascunho_contrato` + edição por `rascunho_id`.
- **Anexos**: `POST /ai/attachments` (bytes conferidos; `Document AI_ATTACHMENT`), chat com `attachmentIds`; Anthropic
  via Files API (apaga no fim). Escritas `cadastrar_cliente`, `anexar_documentos_ao_cliente`,
  `criar_locacao_rascunho` (DRAFT). Ação confirmada volta como resultado para a conversa.
- **Assistente geral** (`mode: "general"`): botão flutuante em toda a gestão (some onde o editor tem o dele).
- **MCP sem upload**: página `/gestao/ia/anexos` + `listar_anexos_enviados`.
- **Cadastro de cliente**: "Preencher pelo documento" (CNH/RG/comprovante → `POST /customers/read-document`).

Testado no dev (banco `localhost:5434`, API em `:3100`): rotas do rascunho com curl, ferramentas pelo runner (MCP e
chat: cadastrar → confirmar → locação → contrato), telas com Puppeteer (IA simulada). **Não testado com IA de verdade**
(o dev não tem chave): leitura das imagens pelo modelo, Files API e o leitor de documento de cliente.
