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

## Falta (nesta ordem)

1. **Loop agêntico** (`infra/ai/agent/`): um por provedor, com tool calling — Anthropic pelo SDK (loop manual:
   `client.beta.messages.stream(...).finalMessage()`, devolver `response.content` inteiro como assistant, tratar
   `end_turn`/`tool_use`/`pause_turn`/`refusal`/`max_tokens`, `anthropicFallback(model)`), OpenAI Chat Completions
   (`tool_calls` / role `tool`), Gemini (`functionDeclarations`, `functionCall`/`functionResponse`, devolver o
   `content` do modelo intacto por causa do thoughtSignature; ferramenta sem parâmetros = sem `parameters`). Máx.
   ~10 passos. Registrar o uso de cada volta no `AiUsage` (`sessionType` contract_chat/proposal_chat — acrescentar
   em `AiSessionType` e nos rótulos). Os helpers `anthropicUsage`/`openAiUsage`/`geminiUsage` já existem.
2. **API do chat**: `POST /api/v1/ai/chat {mode, html, history[{role, content}], message, rentalId?, leadId?}` →
   `{reply, html, changed, steps[{tool, title, ok}]}`; ferramentas = `effectiveTools(staff, "chat")`; histórico
   entre mensagens como texto simples; HTML final passa pelo sanitize do assistente atual.
3. **APIs de gestão** (só ADMIN, 403 para agente): permissões (overview, PUT papel, PUT pessoa), aplicativos
   (listar com autorizações, bloquear), revogar autorização, auditoria (lista filtrada + detalhe). Para qualquer
   staff: `GET /ai/me` (minhas ferramentas, meus aplicativos autorizados, revogar o meu).
4. **Front** (`pistalivre-webapp`): chat ao lado do editor (contrato e proposta) com sugestões; tela
   `/gestao/autorizar-ia` (consentimento); página **Integrações** no menu (provedor + tutoriais + endereço
   `https://pistalivrelocacoes.com.br/api/mcp` + meus apps); **Auditoria** no menu só admin; tela de permissões
   (papel × ferramenta, pessoa × ferramenta, aplicativos e autorizações). Menu precisa de itens só-admin.
5. Documentar em `docs/api-v1.md`, CLAUDE.md (modelo de dados) e `pistalivre-webapp/docs/COMECE-AQUI.md`.
6. Publicar só com aval do dono (ele roda o push com `!`; o classificador bloqueia o Claude).
