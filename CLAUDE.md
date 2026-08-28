# CLAUDE.md — Pista Livre

Guia para o Claude Code (e para devs) trabalharem neste repositório. **Leia antes de mexer.**

## O que é

**Pista Livre** é uma plataforma de **gestão de locadora de veículos**. Backend + frontend num único app **Next.js** (App Router) rodando num **servidor Node customizado** (para hospedar WebSocket no mesmo processo), **PostgreSQL** via Prisma, **tempo real** via Socket.io, **webhooks** de Asaas (pagamento) e Clicksign (assinatura), e **armazenamento S3** para documentos/imagens. Deploy em **Railway**.

Login inicial (seed): `admin@pistalivre.dev` / `admin123`.

## Convenções (IMPORTANTES)

- **Código em inglês** (identificadores, comentários, nomes de arquivo). **Interface em português** (labels, botões, mensagens de validação, PDFs, 404). Rótulos de enum PT ficam em `src/lib/labels.ts` — o domínio guarda os códigos em inglês.
- **URLs em português**, prefixadas por **`/gestao`** (área administrativa; um dia haverá `/area-cliente`). Login em **`/entrar`**. Endpoints técnicos em `/api/*` ficam em inglês.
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
    documents/ document-categories/ users/ payments/ webhooks/
    ports/     EventBus, FileStorage, PdfGenerator, PaymentGateway,
               SignatureProvider, PasswordHasher.
    shared/    errors, pagination, slug, domain-events.
  infra/       ADAPTERS que implementam os ports (Prisma repos, LocalFileStorage +
               S3FileStorage, pdf-lib, Socket.io bus, Asaas, Clicksign, BcryptHasher)
               + composition root `container.ts` (ÚNICO lugar que conhece concretos).
    config/    env.ts (validação zod das variáveis).
  app/         APRESENTAÇÃO (thin) — RSC, server actions, route handlers.
    entrar/            /entrar (login)
    gestao/            layout com sidebar + páginas da área de gestão
      veiculos/  documentos/  usuarios/
    api/               auth, health, files/[...key], vehicles/[id]/datasheet, webhooks/*
  components/  atoms/ (shadcn ui) · molecules/ · organisms/
  lib/         auth (Auth.js v5), utils (cn), http/action error mapping,
               socket-client, labels, format.
server.ts      Servidor customizado: handler do Next + Socket.io no mesmo processo.
```

Trocar um adapter (ex.: storage local → S3, Asaas → outro gateway) é **uma linha** em `src/infra/container.ts`; o domínio não muda. Serviços dependem de abstrações (DIP), ports pequenos (ISP), adapters intercambiáveis (OCP/LSP).

**UI = Atomic Design + shadcn/ui (obrigatório):** páginas compõem `organisms`/`molecules`; **nada de primitivos** (`<input>/<select>/<table>/<button>`) nas páginas. Atoms são shadcn (Radix + cva + `cn`).

### Gotchas de servidor customizado + Next (já resolvidos, manter em mente)
- **instanceof quebra entre bundles**: o mapeamento de erro faz duck-typing em `code`/`httpStatus` (`core/shared/errors.ts`), não em `instanceof`.
- **Singleton module-scoped é invisível entre grafos de módulo**: a instância do Socket.io vive no `globalThis` (`infra/events/socket-registry.ts`). Faça o mesmo para qualquer novo singleton cross-graph.
- **`prisma migrate dev`/`reset` são bloqueados para agentes** (interativos). Gere migrations com `prisma migrate diff --from-schema-datasource ... --to-schema-datamodel ... --script` num `prisma/migrations/<ts>_nome/migration.sql` e aplique com `migrate deploy`.

## Modelo de dados (Prisma)

- **VehicleType** (Carro/Moto/Van) → **Category** (Hatch, Sedan, Street…) — tabelas, escopadas.
- **Brand** → **Model** (find-or-create por slug) — "Toyota"/"toyota" viram uma marca só; modelo escopado à marca.
- **Vehicle**: `plate`, `modelId` (marca derivada de model.brand), `categoryId` (tipo derivado de category.type), `year`, `chassis` (VIN único), `renavam` (único), `rate` + `ratePeriod` (DAILY/WEEKLY/MONTHLY/YEARLY), `mileage`, `color`, `status`.
- **Document** — **POLIMÓRFICO**: uma única tabela com `ownerType` (VEHICLE/CUSTOMER/RENTAL) + `ownerId`. Sem tabela de documentos por entidade. "Espécies" em **DocumentCategory** (Foto, Nota Fiscal, CRLV, IPVA, Seguro, Vistoria, Outro), escopadas por ownerType.
- **User**: `name`, `email` (único), `passwordHash`, `role` (ADMIN/AGENT).
- **Customer, Rental, Payment, WebhookEvent** — schema existe; CRUD de Customer/Rental ainda não implementado.

Migrations em `prisma/migrations`. Seed (`prisma/seed.ts`): admin + 3 tipos, 12 categorias, 9 marcas, 12 modelos, 12 veículos, 7 categorias de documento.

## Feito

- **Auth** (Auth.js v5, credentials + JWT), rotas protegidas, login em `/entrar`.
- **Veículos**: listar/filtrar (tipo+status+busca), **criar/editar/excluir** (excluir apaga os documentos do veículo — banco + bucket, sem órfão). Form com **combobox criável** (marca/modelo/ano: escolhe existente ou "Criar"; ano sugere anos existentes). Transições de status com regras. Ficha técnica em **PDF**.
- **Documentos (polimórficos)**: anexar (imagem/PDF, 15MB), **editar** (troca o tipo → re-homeia no bucket; ou substitui o arquivo) e **excluir** (banco + storage). Botões de **visualizar (olho)** e **baixar**. Página **Documentos** = navegador de pastas estilo Explorer (`Veículos › <veículo pelo nome> › <tipo> › arquivos`) com **breadcrumbs**.
- **Tempo real**: eventos de domínio publicados via Socket.io; feed de atividade no painel.
- **Webhooks**: `POST /api/webhooks/asaas` e `/api/webhooks/clicksign` com verificação de assinatura/HMAC + idempotência (`provider+eventId` único).
- **Storage**: port trocável — `LocalFileStorage` ou `S3FileStorage` (S3-compatível, ex.: Railway/T3). Arquivos **nunca** são estáticos públicos; são servidos pela rota autenticada **`/api/files/[...key]`** (`?dl=1&name=` força download). Bucket privado.
- **Usuários**: criar/editar/excluir + **troca de senha exigindo a senha atual**.
- **UI**: shadcn + Atomic Design, tema **claro/escuro/sistema** (toggle na sidebar), sidebar colapsável, responsivo, dentro do brand.

### Permissões (mínimo, sem perfis elaborados ainda)
- **Admin**: gerencia usuários (a si e a todos): criar, editar dados/perfil, trocar senha (própria), excluir.
- **Agente**: faz tudo o mais que o admin faz, **exceto** criar/editar/excluir OUTROS usuários. Pode editar/excluir a **própria** conta e trocar a **própria** senha, mas **não pode mudar o próprio perfil** (evita auto-promoção).
- Enforcement nas server actions (`src/app/gestao/usuarios/actions.ts`); a UI só espelha. **Ainda não há perfis de permissão além disso** — próximo passo é generalizar.

## Por vir (roadmap)

- **Customers + Rentals** (CRUD) — os documentos polimórficos já servem cliente/locação (só criar categorias com `ownerType`).
- **Cobrança Asaas** ligada ao fluxo de locação (o gateway/adapter já existe).
- **Clicksign send-for-signature** (gerar contrato → assinar → webhook já recebe e emite evento).
- **Perfis de permissão** generalizados (hoje só a regra de usuários acima).
- **`/area-cliente`** (portal do cliente) — por isso o prefixo `/gestao`.
- Categorias de documento gerenciáveis via UI; reset de senha por admin (sem exigir a atual).

## Como rodar

Só Docker (brainrot): builda, sobe Postgres, migra, seeda e inicia.
```bash
cp .env.example .env         # setar AUTH_SECRET; STORAGE_DRIVER=s3 + S3_* para bucket
docker compose up -d         # http://localhost:3000  (login: admin@pistalivre.dev / admin123)
```
Desenvolvimento com hot reload (Postgres no Docker em :5433):
```bash
docker compose up -d db
npm install
npm run db:migrate && npm run db:seed
npm run dev
```
Migrations (gerar sem `migrate dev`, que é interativo): use `prisma migrate diff ... --script` (ver gotcha acima) e `npm run db:deploy`.

## Deploy (Railway)

Roda o container do `Dockerfile` como serviço persistente (Socket.io no processo). `DATABASE_URL` vem do plugin Postgres do Railway. Setar `STORAGE_DRIVER=s3` + `S3_*` (bucket), `AUTH_SECRET`, e os tokens de Asaas/Clicksign nas env vars do projeto. Segredos **nunca** commitados — o `docker-compose` os lê via `${...}` do `.env`/ambiente.

## Docs de integração

- Asaas (pagamentos): https://docs.asaas.com/reference/comece-por-aqui
- Clicksign (assinatura): https://developers.clicksign.com/reference/comece-agora
- Brand: `docs/brand-tokens.md`

## Ambiente local (nota)

Neste WSL, `node`/`npm`/`npx` são funções nvm que travam em shell não-interativo. Use os binários por caminho absoluto: `/home/ojhon/.nvm/versions/node/v22.15.1/bin/{node,npm,npx}` (Node 22).
