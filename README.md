# Pista Livre

Plataforma de **gestão de locadora de veículos**. Backend + frontend num único
app **Next.js** (App Router) rodando num **servidor Node customizado** (para
hospedar WebSocket no mesmo processo), **PostgreSQL** via Prisma, **tempo real**
com Socket.io, **webhooks** de Asaas e Clicksign, e **armazenamento S3** para
documentos/imagens. Deploy em **Railway**.

> Guia técnico completo (arquitetura, modelo de dados, convenções, gotchas):
> [`CLAUDE.md`](./CLAUDE.md).

## Como rodar

Um único `docker-compose.yml` com dois modos (o serviço `db` sobe junto):

```bash
cp .env.example .env               # defina AUTH_SECRET; bucket: STORAGE_DRIVER=s3 + S3_*

docker compose up dev              # DEV: hot reload (bind-mount + next dev)
docker compose up production       # PROD: build cheia (paridade com Railway)
docker compose down                # derruba tudo (simétrico)
```

- Adicione `-d` para rodar em background e `--build` na primeira vez de cada modo
  (ou quando mudar dependências / rodar produção após editar código).
- **Sempre nomeie o modo** no `up` — um `docker compose up` sem argumento tentaria
  subir os dois apps e daria conflito na porta 3000.
- O modo `dev` aplica migrations, gera o client, roda o seed e sobe com HMR.

Login inicial (seed): **`admin@pistalivre.dev`** / **`admin123`** (http://localhost:3000).

As migrations são geradas com `prisma migrate diff ... --script` (ver CLAUDE.md —
`migrate dev` é interativo) e aplicadas com `npm run db:deploy`. Node 22+.

## Rotas

Interface e URLs em **português**, área administrativa sob **`/gestao`** (um dia
existirá `/area-cliente`):

- `/entrar` — login
- `/gestao` — painel
- `/gestao/veiculos` — veículos (`/novo`, `/:id`, `/:id/editar`); vistorias em
  `/:id/vistorias/nova` e `/:id/vistorias/:vistoriaId`
- `/gestao/clientes` — clientes (`/novo`, `/:id`, `/:id/editar`)
- `/gestao/locacoes` — locações (`/nova`, `/:id`, `/:id/editar`); contrato em
  `/:id/contrato/novo`
- `/gestao/modelos-contrato` — modelos de contrato (editor WYSIWYG)
- `/gestao/modelos-vistoria` — requisitos de vistoria por tipo + cadência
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
  **Ficha técnica em PDF**. A quilometragem vem das **vistorias** (não mais do
  cadastro do veículo).
- **Clientes**: CRUD com máscaras (CPF com validação, RG, telefone, CEP),
  **busca de CEP (ViaCEP)** preenchendo o endereço, estado civil por select. A
  **CNH** é dado do cliente (número + emissão + validade), capturada no fluxo de
  contrato e reutilizada; só é pedida de novo quando vence.
- **Locações**: CRUD (normal e **retroativo/histórico**), preço/periodicidade na
  locação, forma e dia de cobrança, **caução dinâmica** (fixa / parcelada semanal
  / entrada + saldos). Painel de status em tempo real; ao ativar uma locação do
  sistema o veículo vira **Alugado** (e volta a **Disponível** ao encerrar).
- **Contratos**: **modelos gerenciáveis na plataforma** (editor WYSIWYG, corpo
  com variáveis `{{...}}` + slot de caução por tipo). Gerar contrato de uma
  locação → **pré-visualização editável** → **PDF** (Chromium/Puppeteer, fonte
  Arial), congelado como snapshot e anexado à locação. Bloqueio: só gera com
  **CNH válida** do cliente. (Envio para assinatura no Clicksign fica para as
  integrações.)
- **Vistorias**: por veículo, com **requisitos configuráveis por tipo** (fotos
  rotuladas — "Frente", "Painel/hodômetro"… — + km). Fluxo guiado (um bloco por
  requisito, obrigatórias exigidas), histórico da mais antiga à atual, km atual
  derivado da última. No mobile, upload de imagem abre a **câmera**; upload geral
  permite câmera e/ou arquivos. Cadência (política) alimenta a cláusula de
  vistoria do contrato.
- **Documentos polimórficos**: uma tabela para qualquer dono (`ownerType` =
  VEHICLE/CUSTOMER/RENTAL/INSPECTION + `ownerId`). **Upload em lote** (dropzone —
  arrastar, escolher ou câmera; tipo por arquivo), **editar**, **excluir**
  (inclusive **seleção múltipla**), **visualizar** e **baixar**. Página
  **Documentos** = navegador de pastas estilo Explorer com **breadcrumbs**.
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

Integrações ficaram por último (o app roda sozinho hoje):

- **Cobrança Asaas** ligada ao fluxo de locação (gateway e webhook já existem).
- **Integração bancária — deferida.** Bancos da operação (C6 + Inter) ficam
  manuais por ora; cobrança e reembolso seguem 100% Asaas (o pix de reembolso
  já sai pelo Asaas). Reavaliar depois: **Inter API**
  ([developers.inter.co](https://developers.inter.co/docs/category/introdução))
  como executor de pix de reembolso (grátis), e **Pluggy/Open Finance**
  ([pluggy](https://docs.pluggy.ai/docs/quick-pluggy-introduction)) só-leitura
  para a visão consolidada do C6 (que não tem API própria). Tudo atrás de port.
- **Clicksign _send-for-signature_** (contrato já é gerado; falta enviar para
  assinatura → o webhook já recebe e o `Contract` tem os campos de assinatura).
- **Brevo** (e-mail/notificações — ex.: lembretes de vistoria e cobrança).

Fora integrações:

- **`/area-cliente`** (portal do cliente — locatário faz vistorias/km).
- **Perfis de permissão** generalizados (hoje só a regra de usuários).
- Registro de **manutenções** (dispara leitura de km) ligado à vistoria.
- Categorias de documento gerenciáveis pela UI; reset de senha por admin.

## Deploy (Railway)

Roda o container do `Dockerfile` como serviço persistente (Socket.io no
processo). `DATABASE_URL` vem do plugin Postgres do Railway. Defina
`STORAGE_DRIVER=s3` + `S3_*`, `AUTH_SECRET` e os tokens de Asaas/Clicksign nas
variáveis do projeto — segredos **nunca** são commitados (o `docker-compose` lê
via `${...}` do `.env`/ambiente).

> A imagem instala **Chromium + fontes** (geração de PDF dos contratos via
> Puppeteer), então é ~300 MB maior. O `db:deploy` roda no boot, mas o **seed
> não roda em produção** — os **modelos de contrato**, **requisitos de vistoria**
> e a **política de vistoria** precisam ser cadastrados pela UI (ou por um seed
> manual) no ambiente de produção.

## Documentação das integrações

- **Asaas** (pagamentos): https://docs.asaas.com/reference/comece-por-aqui
- **Banco Inter** (API direta — candidata a pix de reembolso; deferido): https://developers.inter.co/docs/category/introdução
- **Pluggy** (agregação Open Finance — leitura C6/Inter; deferido): https://docs.pluggy.ai/docs/quick-pluggy-introduction
- **Clicksign** (assinatura): https://developers.clicksign.com/reference/comece-agora
