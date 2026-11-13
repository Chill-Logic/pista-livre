# Plano — Smart Search (busca universal, Ctrl+K, sem IA)

> **Status (2026-11-12): as 3 fases foram feitas juntas** (pedido do dono: "faz tudo logo") — backend
> 1.6.0 + webapp 1.3.0. Respostas às perguntas do fim: tudo de uma vez; só na gestão (portal fica de
> fora); peso no ranking: locações › cobranças › clientes › veículos. Detalhes de como ficou em
> `docs/api-v1.md` (seção "Busca universal") e no `CLAUDE.md`. Diferenças do plano: sem extensão
> `unaccent` (o texto chega dobrado do app) e sem coluna `url` (o webapp monta a rota pelo `target`).

Pedido do dono em 2026-11-12: "um motor de busca desse [command palette estilo DocSearch/Algolia]
que seja capaz de achar qualquer coisa em qualquer lugar SEM IA". Este documento é o ponto de
partida de uma sessão nova: o dono vai abrir e dizer **"vamos implementar o smart search"**.

Leia antes: `CLAUDE.md` deste repo e `../pistalivre-webapp/CLAUDE.md` (regras de UI do webapp).

## O que é

Uma caixa de busca única (Ctrl+K ou `/` em qualquer tela da gestão; no celular, tela cheia que sobe
de baixo) que acha **dados, telas, ações e o manual**, com resultados **agrupados por tipo**,
navegação por teclado, destaque do trecho que bateu e ações rápidas no resultado. Sem LLM: índice
de texto + tolerância a erro de digitação + reconhecimento de padrões.

## Decisões já tomadas (com o dono)

- **Sem IA** na busca. O Livrinho pode USAR a busca depois (ferramenta `buscar_tudo`), não o contrário.
- **Começar no PostgreSQL** (sem serviço novo, dado não sai do sistema). Meilisearch/Typesense no
  Railway só se ficar lento ou faltar recurso. **Algolia não** (pago e hospeda dado de cliente fora).
- **Em fases** (abaixo). A fase 1 é só front.

## Experiência (webapp)

- Atalhos: **Ctrl+K / Cmd+K** e **`/`** (fora de campos de texto). Botão de busca no header (desktop)
  e no menu (celular). O "Buscar no menu" atual (`components/molecules/nav-search`, usado no
  `sidebar-nav`) é absorvido pela busca nova ou passa a abri-la.
- Caixa vazia: buscas recentes (localStorage, por usuário) + atalhos sugeridos.
- Resultados agrupados, nesta ordem padrão: Atalho exato (padrão reconhecido) › Clientes ›
  Locações › Veículos › Cobranças › Manutenções › Débitos › Leads/Propostas › Documentos ›
  Telas › Ações › Manual. Até ~5 por grupo + "ver mais".
- Cada item: ícone do tipo, título, subtítulo (ex.: placa · cliente · situação), trecho com o termo
  em **negrito**, e ações (Enter abre; ação secundária com Tab/menu: "copiar pix", "abrir extrato"…).
- Teclado: ↑/↓, Enter, Esc; foco preso na caixa (Dialog Radix). Debounce ~150 ms; cancelar request
  anterior. Estados: carregando (skeleton das linhas), vazio ("nada encontrado" + sugestões),
  erro.
- **Desktop usa o espaço**: no desktop a caixa é larga (max-w-3xl) com uma coluna de prévia à
  direita do item selecionado (ex.: resumo da locação), no celular uma lista só. Conferir em 1366 e
  390 com Puppeteer antes de publicar.

## O que a busca acha

1. **Telas e menus**: as rotas de `constants/navigation.ts` (já existem rótulos e ícones).
2. **Ações**: "Nova locação", "Novo cliente", "Nova manutenção", "Registrar recebimento", "Emitir
   cobrança avulsa", "Pré-cadastro (copiar link)", "Ações da IA"… (lista declarada no webapp,
   cada uma com rota/handler).
3. **Manual do Livrinho**: as seções de `src/lib/ai-tools/system-guide.ts` (título + keywords +
   texto). Expor por um endpoint leve ou gerar um JSON estático no build.
4. **Dados** (backend): Customer (nome, e-mail, telefone), Rental (código, cliente, placa,
   situação), Vehicle (placa, modelo, cor, ano), Payment (descrição, valor, vencimento, cliente),
   Maintenance (serviços, oficina, descrição, placa), CustomerDebt (origem, descrição, valor),
   Inspection (placa, data), Lead (nome, telefone, veículo desejado), Proposal, Partner, Supplier
   (custo fixo), Document (nome do arquivo + categoria; depois o texto de PDFs).

## Atalhos por padrão (antes da busca de texto)

| Entrada | Detecção | Resultado direto |
|---|---|---|
| `TUJ4I72`, `tuj-4i72` | placa (antiga e Mercosul) | veículo + locação atual |
| `LOC-XXXXXXXX` | código de locação | a locação |
| 11 dígitos com/sem máscara | CPF (valida DV) | cliente via `documentHash` (blind index — CPF é cifrado) |
| 10–11 dígitos com DDD | telefone | cliente/lead |
| `130,16`, `R$ 130,16` | valor | cobranças, débitos, manutenções, despesas com esse valor |
| `22/07`, `22/07/2026` | data | o que aconteceu no dia (vencimentos, pagamentos, manutenções, vistorias) |
| `E` + 31 caracteres | ID de pix (E2E) | o lançamento (extrato/recebimento) se houver |
| e-mail | e-mail | cliente/lead/usuário |

Funções puras de detecção (com teste `node:test`) num módulo do core, ex.:
`src/core/search/search-patterns.ts`.

## Backend (fase 2+)

- **Migration** (escrita à mão, ver gotchas do `CLAUDE.md`): `CREATE EXTENSION IF NOT EXISTS
  pg_trgm; CREATE EXTENSION IF NOT EXISTS unaccent;` — hoje NENHUMA extensão está ligada.
  Confirmar que o Postgres do Railway permite (permite as duas, mas testar no dev primeiro).
- **Tabela `search_entries`** (`@@map`): `companyId`, `entityType`, `entityId` (único com o tipo),
  `title`, `subtitle`, `body`, `url` (rota do webapp), `occurredAt` (para data/recência),
  `amount` (para busca por valor), `tsv tsvector` (gerada: `to_tsvector('portuguese',
  unaccent(title || ' ' || subtitle || ' ' || body))`), índices GIN em `tsv` e GIN trigram em
  `unaccent(lower(title))`.
- **Atualização**: um `SearchIndexer` no core com `upsert(entity)`/`remove(type,id)` por tipo
  (projeção pequena e explícita, **nunca** PII cifrada: CPF/RG/CNH/endereço ficam fora). Chamado
  pelos serviços nas escritas (ou ouvindo os eventos de domínio que o `SocketEventBus` já publica)
  + **reconstrução completa** num script/job (`db:search:rebuild`, idempotente) para backfill e
  conserto.
- **Consulta** (`GET /api/v1/search?q=&types=&limit=`, `requireBearerStaff`):
  1. padrões (tabela acima) → resultados "Atalho";
  2. `websearch_to_tsquery('portuguese', unaccent(q))` com `ts_rank` + `ts_headline` (trecho);
  3. complemento por similaridade trigram (`%`/`similarity`) para erro de digitação, e o
     `core/shared/fuzzy.ts` (fonético `soundOf`) para nomes;
  4. ranking: exato > prefixo > ts_rank > trigram; peso por tipo; recência; entidade "ativa"
     (locação ativa, cliente com locação) sobe. Retorno agrupado `{groups:[{type, items}]}`.
- **Escopo**: filtrar por `companyId` (multi-tenant Fatia 3 já tem a coluna). Portal do cliente
  fica de fora nesta etapa (se entrar um dia, só os dados dele).
- **Ferramenta da IA** (fase 3): `buscar_tudo` em `src/lib/ai-tools/tools/` (kind read) usando o
  mesmo serviço — e atualizar o manual (`system-guide.ts`) com o Ctrl+K.

## Fases e entregas

1. **Fase 1 — só webapp**: command palette (Dialog + Command do Radix/cmdk se já houver; o
   átomo `components/atoms/command` existe — conferir), atalhos de teclado, telas/menus, ações e
   o manual (índice local com o fuzzy do front). Publicar (minor do webapp) e colher feedback.
2. **Fase 2 — índice no Postgres**: migration de extensões + `search_entries`, indexer, rebuild,
   endpoint, padrões (placa, LOC, CPF, telefone, e-mail). Palette passa a misturar local + servidor.
   Backend minor + webapp minor.
3. **Fase 3 — valor, data, documentos, IA**: busca por valor/data, nome/categoria de documento e
   texto de PDF (extração de texto sem IA, ex.: `pdf-parse`/pdf.js; imagem fica de fora — OCR é
   outra conversa), ferramenta `buscar_tudo` no Livrinho/MCP.

Cada fase: tipos (`tsc`), lint `--max-warnings 0`, grep de HTML nativo (webapp), testes
`node:test` das funções puras, Puppeteer em 1366 e 390, e só então pedir o aval para publicar.

## Regras do projeto que valem aqui (resumo)

- Código em inglês, interface em português; zero HTML nativo fora de `components/atoms`; atomic
  design; `Row`/`Col`; skeleton no formato real; **desktop usa o espaço** (não coluna estreita).
- Webapp: várias sessões na MESMA pasta → `git add <caminhos>`, `git pull --rebase --autostash`,
  nada de `-A`. **Push na `main` = deploy** (Vercel / Railway): **só com aval do dono**. Branch de
  trabalho do backend: `feat/api-v1-spa` (push a cada entrega é ok).
- Versão semver a cada publicação + tag `vX.Y.Z`; só dizer "no ar" quando `/api/health` e
  `/version.json` mostrarem a versão nova. Hoje: backend **1.5.0**, webapp **1.2.4**.
- Ferramentas da IA não podem importar `next/*` (nem `@/lib/api-v1`, `@/lib/oauth/http`).
- Dev local: banco `localhost:5434` (container `pista-livre-db-1`), backend
  `DATABASE_URL=postgresql://postgres:postgres@localhost:5434/pista_livre PORT=3100 npx tsx
  --env-file-if-exists=.env server.ts`, webapp `VITE_API_URL=http://localhost:3100/api node
  node_modules/vite/bin/vite.js --host --port 5173 --strictPort`; login `admin@pistalivre.dev` /
  `admin123` (token no localStorage `pl:auth-token`). **Não subir dois backends ao mesmo tempo**
  (um apaga o `.next` do outro). Para parar: matar o processo da porta (o TaskStop não mata o node).

## Perguntas para o dono no começo da sessão

1. Começar pela fase 1 (rápida, só front) ou ir direto à 2?
2. A busca entra também no portal do cliente (só os dados dele) ou só na gestão por enquanto?
3. Algum resultado que ele mais procura no dia a dia (para pesar no ranking)?
