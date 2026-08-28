# Pista Livre

Plataforma de **gestão de locadora de veículos**. Backend + frontend num único
app **Next.js** (App Router) rodando num **servidor Node customizado** (para
hospedar WebSocket no mesmo processo), **PostgreSQL** via Prisma, **tempo real**
com Socket.io, **webhooks** de Asaas e Clicksign, e **armazenamento S3** para
documentos/imagens. Deploy em **Railway**.

> Guia técnico completo (arquitetura, modelo de dados, convenções, gotchas):
> [`CLAUDE.md`](./CLAUDE.md).

## Como rodar

Só Docker — builda o app, sobe o Postgres, aplica as migrations, roda o seed e
inicia:

```bash
cp .env.example .env      # defina AUTH_SECRET; para usar o bucket: STORAGE_DRIVER=s3 + S3_*
docker compose up -d      # http://localhost:3000
```

Login inicial (seed): **`admin@pistalivre.dev`** / **`admin123`**.

Derrubar: `docker compose down` (`-v` também apaga banco e uploads locais).

### Desenvolvimento com hot reload

Postgres no Docker (porta 5433), app no host:

```bash
docker compose up -d db
npm install
npm run db:migrate && npm run db:seed
npm run dev
```

Requer Node 22+. As migrations são geradas com `prisma migrate diff ... --script`
(ver CLAUDE.md — `migrate dev` é interativo) e aplicadas com `npm run db:deploy`.

## Rotas

Interface e URLs em **português**, área administrativa sob **`/gestao`** (um dia
existirá `/area-cliente`):

- `/entrar` — login
- `/gestao` — painel
- `/gestao/veiculos` — veículos (listar, `/novo`, `/:id`, `/:id/editar`)
- `/gestao/documentos` — navegador de documentos (pastas + breadcrumbs)
- `/gestao/usuarios` — usuários
- `/api/*` — endpoints técnicos (auth, health, `files/[...key]`, `webhooks/*`,
  ficha técnica do veículo) — mantidos em inglês.

## Arquitetura

**Ports & adapters (hexagonal)**: o domínio (`src/core`) não conhece Next,
Prisma, Socket.io, Asaas, Clicksign nem S3. Os adapters (`src/infra`) são
plugados no composition root `src/infra/container.ts` — trocar storage, gateway
de pagamento etc. é uma linha. O front usa **Atomic Design + shadcn/ui**
(`atoms`/`molecules`/`organisms`); páginas compõem organisms, sem primitivos.

## Funcionalidades

- **Autenticação** (Auth.js v5, credenciais + JWT), rotas protegidas.
- **Veículos**: listar/filtrar (tipo, status, busca), **criar, editar e
  excluir** (excluir apaga os documentos do veículo — banco e bucket). Tipos,
  categorias, marcas e modelos são **tabelas** (marca/modelo com _find-or-create_
  por slug; combobox criável no formulário). Regras de transição de status.
  **Ficha técnica em PDF**.
- **Documentos polimórficos**: uma tabela para qualquer dono (`ownerType` +
  `ownerId`). Anexar (imagem/PDF, 15 MB), **editar** (troca o tipo → re-homeia no
  bucket; ou substitui o arquivo), **excluir**, **visualizar** e **baixar**.
  Página **Documentos** = navegador de pastas estilo Explorer
  (`Veículos › veículo › tipo › arquivos`) com **breadcrumbs**.
- **Armazenamento**: port trocável — disco local ou **S3** (S3-compatível). Os
  arquivos **nunca** são estáticos públicos; são servidos por uma rota
  autenticada `/api/files/[...key]` (`?dl=1` força download). Bucket privado.
- **Usuários**: criar, editar e excluir + **troca de senha exigindo a senha
  atual**. Regra de acesso: **Admin** gerencia todos; **Agente** só a própria
  conta (não cria/edita/exclui outros nem muda o próprio perfil).
- **Tempo real**: eventos de domínio via Socket.io; feed de atividade no painel.
- **Webhooks**: `POST /api/webhooks/asaas` e `/api/webhooks/clicksign` com
  verificação de assinatura/HMAC e idempotência (`provider+eventId` único).
- **UI**: tema claro/escuro/sistema, sidebar colapsável (drawer no mobile),
  responsivo, dentro do brand Pista Livre (`docs/brand-tokens.md`).

## Próximos passos

- **Clientes e Locações** (CRUD) — os documentos polimórficos já servem
  cliente/locação, é só criar categorias com o `ownerType`.
- **Cobrança Asaas** ligada ao fluxo de locação (o gateway já existe).
- **Clicksign _send-for-signature_** (gerar contrato → assinar → o webhook já
  recebe e emite o evento).
- **Perfis de permissão** generalizados (hoje só a regra de usuários acima).
- **`/area-cliente`** (portal do cliente).
- Categorias de documento gerenciáveis pela UI; reset de senha por admin (sem
  exigir a senha atual).

## Deploy (Railway)

Roda o container do `Dockerfile` como serviço persistente (Socket.io no
processo). `DATABASE_URL` vem do plugin Postgres do Railway. Defina
`STORAGE_DRIVER=s3` + `S3_*`, `AUTH_SECRET` e os tokens de Asaas/Clicksign nas
variáveis do projeto — segredos **nunca** são commitados (o `docker-compose` lê
via `${...}` do `.env`/ambiente).

## Documentação das integrações

- **Asaas** (pagamentos): https://docs.asaas.com/reference/comece-por-aqui
- **Clicksign** (assinatura): https://developers.clicksign.com/reference/comece-agora
