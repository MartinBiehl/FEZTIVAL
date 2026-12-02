# AGENTS.md

Este arquivo descreve o projeto como ele existe hoje e orienta mudanças futuras.

## Visão do produto

Feztival é um marketplace web que conecta artistas locais — músicos, DJs e bandas —
a pessoas e empresas que organizam eventos. O mercado inicial é Ivoti e cidades
próximas do Vale do Sinos.

O produto tem dois públicos:

- **Contratantes:** descobrem artistas, comparam perfis e enviam pedidos de contratação.
- **Artistas:** apresentam seu trabalho, serviços e disponibilidade e administram propostas.

O fluxo central é: explorar → conhecer o artista → enviar uma proposta → confirmar →
avaliar. O Feztival não é uma rede social nem um aplicativo de relacionamento.

## Arquitetura atual

O repositório contém uma única aplicação Next.js, que é também o backend:

```text
Browser
  └── Next.js (App Router) + React 19
      ├── roteamento por arquivo em src/app
      ├── JavaScript/JSX
      ├── CSS modular por componente/página
      ├── Server Components (leitura), Server Actions e Route Handlers (escrita e autenticação)
      ├── autenticação própria: senha com scrypt, sessão em cookie httpOnly
      ├── fotos dos artistas em disco (MEDIA_DIR), servidas por /media
      └── Postgres (driver pg), acessado só pelo servidor
```

Tecnologias em uso:

| Camada | Tecnologia |
|---|---|
| Framework / build | Next.js 16 (App Router, Turbopack) |
| Interface | React |
| Rotas | Roteamento por arquivo do App Router |
| Linguagem | JavaScript + JSX |
| Estilos | CSS puro, mobile-first |
| Dados | PostgreSQL 17, lido em Server Components |
| Cliente do banco | `pg` (node-postgres), SQL parametrizado, sem ORM |
| Autenticação | Própria (`src/lib/auth.js`): e-mail e senha ou Google (OpenID Connect, `src/lib/googleAuth.js`), sessão em cookie |
| E-mail | `nodemailer` via `SMTP_URL`; em desenvolvimento, impresso no terminal |
| Arquivos | Disco local (`MEDIA_DIR`), servido pelo Route Handler `/media` |
| Escrita | Server Actions; Route Handlers para o link de confirmação, a sessão do Header e as fotos |

Não existe backend separado: a camada de servidor do Next (Server Components, Server
Actions, Route Handlers) é o backend e a única coisa que fala com o banco. O navegador
nunca recebe credencial de banco. Não há dado simulado no repositório — `src/data`
foi removido. As cores do wordmark, únicas que restavam ali, vivem no próprio
`BrandLogo`, o único consumidor.

Todas as telas leem do banco. As públicas filtram `is_published`; `/painel` e
`/minhas-reservas` filtram pelo usuário da sessão dentro de cada query.

> **Migração do Supabase (outubro de 2026).** Até o commit `812b02e` o backend era o
> Supabase (Postgres com RLS, Auth e Storage). Foi trocado por este backend próprio
> antes de existir qualquer usuário real, então não houve migração de dados. As 11
> migrations antigas foram consolidadas em `db/migrations/0001_schema.sql`; o histórico
> delas segue no Git.

Não há TypeScript, Tailwind, ORM ou monorepo neste momento. Não introduza essas
tecnologias como se já fizessem parte do projeto.

`next.config.js` traz `agentRules: false`: sem isso o `next dev` anexa automaticamente
um bloco de instruções ao final deste arquivo, que é mantido à mão. Não remova a flag.

A migração de Vite para Next.js foi aprovada e executada na Fase 1, motivada por SEO:
perfis de artista precisam ser indexáveis, e o Vite entregava HTML praticamente vazio.
O legado do Vite (`index.html`, `src/App.jsx`, `src/main.jsx`, `vite.config.js`, os
scripts `*:vite` e os pacotes `vite`, `@vitejs/plugin-react` e `react-router-dom`) foi
removido após a aprovação da paridade visual. Para consultar o projeto original, use um
worktree no último commit anterior à migração:

```bash
git worktree add ../feztival-vite c0ba3a4
```

## Estrutura

```text
src/
├── app/              # rotas do App Router (layouts, page.jsx, not-found)
├── components/       # componentes compartilhados
├── context/          # AuthContext (usuário logado, no navegador)
├── images/           # imagens locais
├── lib/              # acesso a dados, Server Actions e formatação
├── views/            # uma pasta por página (antes: pages/)
├── styles/           # tokens e estilos globais
└── hooks/            # hooks compartilhados
```

`src/lib` concentra o acesso a dados e a formatação:

| Arquivo | Papel |
|---|---|
| `db.js` | pool do Postgres: `query`, `queryOne`, `transaction` (só servidor) |
| `auth.js` | senhas, sessão (`getCurrentUser`, `createSession`), tokens de e-mail |
| `googleAuth.js` | "Continuar com Google": ida ao Google, troca do code, entrada ou cadastro pendente |
| `mail.js` | e-mails de confirmação e de código de recuperação |
| `account.js` | `createAccountRows` (cria `profiles` e o rascunho em `artists`), `findOwnArtist`, `safeNextPath`, `slugify` |
| `accountActions.js` | Server Actions de login, cadastro (inclusive o que completa o do Google), saída e recuperação de senha |
| `bookingActions.js` | Server Actions de proposta, mudança de status e avaliação |
| `bookingQueries.js` | leituras do painel (propostas e perguntas sem resposta) e de "Minhas reservas" |
| `questionActions.js` | Server Actions de pergunta pública e resposta do artista |
| `bookingDisplay.js` | rótulos de status, datas no fuso de São Paulo, valores |
| `artistActions.js` | contagem de visualização do perfil |
| `profileEditor.js` | leitura do editor de perfil e catálogos |
| `profileOptions.js` | opções fixas do editor (durações, infraestrutura), usadas pela tela e pela validação |
| `timeOfDay.js` | horário digitado (HH:MM): formatação do campo `TimeInput` e validação das Server Actions |
| `profileActions.js` | Server Actions do perfil do artista: salvar o formulário, foto principal e galeria |
| `artistMedia.js` | imagens: caminhos, URL pública e redução da foto no navegador (servidor e navegador) |
| `mediaStorage.js` | grava, lê e apaga as fotos em `MEDIA_DIR` (só servidor) |
| `artistQueries.js` | leitura de artistas; converte a linha do banco para a forma das telas |
| `artistDisplay.js` | formata campos que podem estar vazios (nota, preço, duração) |
| `artistSeo.js` | título, descrição e JSON-LD dos perfis |
| `dailyShuffle.js` | embaralhamento estável por dia, da ordenação "Recomendados" |
| `site.js` | URL absoluta e metadados do site |

Os módulos que falam com o banco ou com o disco começam com `import 'server-only'`:
importá-los de um Client Component quebra o build, em vez de vazar código de servidor
para o navegador. Constante que a tela também precisa vai para um módulo sem banco
(como `profileOptions.js`).

Na raiz, fora de `src/`:

```text
db/
├── migrations/       # schema versionado, aplicado por npm run db:migrate
├── tests/            # testes SQL dos triggers (npm run db:test)
└── seed.sql          # os 8 artistas de demonstração
scripts/db.js         # executor de migrations, seed e testes SQL
tests/                # testes das Server Actions contra um Postgres real (npm test)
storage/              # MEDIA_DIR padrão em desenvolvimento (fora do Git)
compose.yaml          # Postgres e Mailpit do desenvolvimento (docker compose up -d)
Dockerfile            # imagem de produção (saída standalone do Next)
deploy/               # pilha da VPS: compose, deploy.sh, backup.sh e Caddy (ver "Ambientes e deploy")
.github/workflows/    # CI/CD: testes, imagem no GHCR e deploy
```

Cada página mantém seu JSX e CSS juntos em `src/views/NomeDaPagina`. Componentes
reutilizados por mais de uma página ficam em `src/components`.

A pasta foi renomeada de `pages/` para `views/` porque `pages` é nome reservado pelo
Next.js (Pages Router) e colidia com o App Router, quebrando o build.

Os arquivos em `src/app` são apenas roteamento: cada `page.jsx` importa a view
correspondente. Marque `'use client'` somente onde há estado, efeitos, handlers ou
animação (`motion`); o resto permanece Server Component.

As rotas com Header e Footer ficam no Route Group `src/app/(public)/`, que carrega o
shell `site-shell`. As rotas de acesso (`/entrar*`) e as autenticadas (`/painel`,
`/minhas-reservas`) ficam fora do grupo, sem shell — preservando a distinção que o
`App.jsx` do Vite fazia com `PublicLayout`.

### Imagens importadas

No Vite, `import foto from './foto.png'` devolvia uma **string**. No Next devolve um
**objeto** `{ src, width, height }`. Portanto use sempre `foto.src`:

```jsx
<img src={foto.src} />                                  // correto
<div style={{ backgroundImage: `url(${foto.src})` }} />  // correto
<img src={foto} />                                      // vira "[object Object]" e dá 404
```

Vale também para imagens guardadas em módulos de dados: resolva `.src` no próprio
módulo, para que todos os consumidores recebam string. Essa diferença causou uma
regressão em que nenhuma imagem carregava, em 5 rotas e 3 padrões diferentes.

`next/image` **não** é usado: adotá-lo exigiria mudar o CSS das imagens. Decisão a
revisitar em fase futura.

## Rotas do produto

| Página | Rota | Papel |
|---|---|---|
| Landing institucional | `/` | Explica marca, proposta e confiança |
| Explorar artistas | `/explorar` | Catálogo, busca por data, pesquisa e filtros (`?data=`, `?hora=`) |
| Perfil do artista | `/artista/:slug` | Portfólio, serviços e agenda (`?data=` já escolhe o dia) |
| Pedido de contratação | `/reservar/:slug` | Formulário de proposta (`?data=` e `?hora=` preenchem) |
| Login | `/entrar` | Login único; o destino sai da conta (`destinationFor`) |
| Login legado | `/entrar/contratante`, `/entrar/artista` | Redirecionam para `/entrar` mantendo a query |
| Escolha de cadastro | `/cadastro` | Escolha entre contratante e artista (preserva `?next=`) |
| Cadastro | `/cadastro/contratante`, `/cadastro/artista` | Criação de conta |
| Completar cadastro | `/cadastro/completar` | Quem voltou do Google sem conta informa WhatsApp e termos |
| Recuperação de senha | `/recuperar-senha`, `/codigo`, `/nova-senha` | E-mail → código → nova senha |
| Painel do artista | `/painel` | Propostas recebidas e agenda (exige login) |
| Editor de perfil | `/painel/perfil` | Cadastro público do artista e publicação (exige login) |
| Agenda do artista | `/painel/agenda` | Folgas, horários especiais e shows no calendário (exige login) |
| Reservas do cliente | `/minhas-reservas` | Acompanhamento de pedidos (exige login) |
| Confirmação de e-mail | `/auth/confirm` | Route Handler: abre a sessão do link enviado no cadastro |
| Google | `/auth/google`, `/auth/google/callback` | Route Handlers: ida ao Google e volta |
| Redirect legado | `/artistas` | Redireciona (307) para `/explorar` |
| Não encontrada | qualquer outra | 404 real, com link para início e catálogo |

São **11 comportamentos de rota**, não 9: as 9 páginas acima mais o redirect de
`/artistas` e o 404. Os dois últimos existiam no `App.jsx` do Vite como `<Navigate>`
e não estavam documentados.

O catch-all antes redirecionava para `/`. Hoje retorna 404 real: redirecionar sinaliza
ao buscador que a URL quebrada é válida e polui o índice — o oposto do objetivo da
migração. Já `/artistas` → `/explorar` é redirect legítimo de URL antiga e continua 307.

Nas rotas dinâmicas (`/artista/[slug]`, `/reservar/[slug]`) o slug é resolvido no
`page.jsx`, que é Server Component: `await params`, busca no banco e `notFound()`
se não existir. `notFound()` não funciona em Client Component, e resolver no servidor
garante o 404 já no HTML inicial. A view recebe o artista por prop.

As duas rotas usam ISR: `generateStaticParams` devolve lista vazia e `revalidate = 3600`.
Cada perfil é renderizado no primeiro acesso e fica em cache como HTML estático — o
buscador recebe a página completa, o ponto central do SEO —, e os já gerados se
atualizam em até uma hora. A lista vazia é de propósito: **o build não lê o banco**,
porque a imagem Docker é montada sem ele. Pelo mesmo motivo `/explorar` e o sitemap são
renderizados a cada acesso (`dynamic = 'force-dynamic'`), e `db.js` só cria a conexão na
primeira consulta. Não reintroduza leitura do banco no build: ela quebra o CI.

## Regras de frontend

- Preserve React, Next.js, JavaScript e CSS puro até que uma migração seja aprovada.
- Não converta para TypeScript nem introduza Tailwind sem decisão explícita.
- Prefira componentes pequenos e reutilizáveis a marcação duplicada.
- `next/link` não marca o item de navegação ativo, como o `NavLink` do React Router
  fazia. O `Header` compara `usePathname()` e aplica a classe `active` à mão, porque
  `Header.css` estiliza `.site-header__nav a.active`.
- Não reintroduza dados simulados: o que a tela exibe vem do banco, e o que não
  existe nele é omitido ou tratado como vazio (ver "Campos vazios na interface").
- Toda nova tela deve funcionar em celular e desktop.
- Elementos interativos precisam de estados de foco, rótulos acessíveis e navegação
  por teclado.
- Respeite `prefers-reduced-motion`.
- Não registre senhas, tokens ou dados pessoais no console.
- Não adicione segredos ao repositório.

## Identidade visual atual

A marca combina uma base editorial clara com superfícies escuras e acentos vibrantes:

- amarelo `#FFD600`
- laranja `#FF6B35`
- rosa `#FF3CAC`
- roxo `#B36AFF`
- azul `#00D4FF`
- texto principal `#111111`
- fundo quente `#F5F4F0`

Tipografia: **Syne** para títulos e marca; **Inter** para interface e texto.
(DM Sans foi a intenção original de design e não chegou a ser implementada —
decisão pendente para fase futura.)

Inter é declarada em `body` (`global.css`) e herdada por todo o resto — inclusive por
botões e campos, graças à regra `body, button, input, select, textarea { font: inherit }`.
Syne é sempre declarada explicitamente, por ser a exceção. Por isso há ~47 declarações
de Syne e apenas 5 de Inter.

> **Bug pré-existente, não corrigido:** `src/views/ArtistProfile/ArtistProfile.css:468`
> declara `font-family: sans-serif` em vez de `'Inter', system-ui, sans-serif`, então
> esse trecho cai na sans-serif genérica do navegador. Vem de antes da migração;
> corrigir alteraria o visual, o que estava fora do escopo da Fase 1.

## Limites atuais

- Os artistas do catálogo são o seed de demonstração (`db/seed.sql`).
- O editor envia só fotos: vídeo e áudio (`artist_media.type`) ainda não têm tela.
- Perguntas não têm moderação na interface: nascem `published` e o artista não
  consegue ocultá-las (`moderation_status` não é gravável pelo navegador).
- Pagamentos não estão implementados; as tabelas (`payments` e afins) já existem.
- O produto não inclui chat privado direto; dúvidas podem aparecer como perguntas
  públicas no perfil.
- Não há aplicativo nativo.

## Comandos

```bash
cp .env.example .env.local   # DATABASE_URL, MEDIA_DIR, SMTP_URL
npm install
npm run dev      # Next.js em http://localhost:3000
npm run build    # não precisa do banco (ver "Rotas do produto")
npm run start    # serve o build de produção
```

Banco de dados (Postgres 17; em desenvolvimento, `docker compose up -d` — que sobe
`feztival` e `feztival_test` na porta 5433, URLs no `.env.example` — ou
`brew install postgresql@17`):

```bash
createdb feztival
npm run db:migrate   # aplica as migrations de db/migrations ainda não aplicadas
npm run db:seed      # 8 artistas de demonstração (recusa rodar com NODE_ENV=production)
npm run db:test      # testes SQL dos triggers, numa transação desfeita no fim
createdb feztival_test
TEST_DATABASE_URL=postgres://localhost:5432/feztival_test npm test
```

`npm test` **apaga e recria** o banco de `TEST_DATABASE_URL` a cada execução e se
recusa a rodar se ele for o mesmo de `DATABASE_URL`.

Migration nova é um arquivo `db/migrations/NNNN_nome.sql` com o próximo número.
`schema_migrations` registra o que já rodou; cada arquivo roda numa transação. Depois de
puxar código novo, rode `npm run db:migrate`: um banco atrasado recusa o que o código já
aceita. O atalho do Windows (`Desktop\Feztival.cmd`) faz isso ao abrir.

Variáveis de ambiente (todas só do servidor; nenhuma é `NEXT_PUBLIC_`):

| Variável | Papel |
|---|---|
| `DATABASE_URL` | conexão com o Postgres |
| `MEDIA_DIR` | pasta das fotos enviadas (padrão `storage/media`). Precisa de disco persistente |
| `SMTP_URL` | SMTP dos e-mails de conta. Vazio só em desenvolvimento: os e-mails vão para o terminal. Em produção a falta dele é erro |
| `MAIL_FROM` | remetente dos e-mails |
| `SITE_URL` | domínio canônico de produção (sitemap, canonical, Open Graph, JSON-LD). Páginas estáticas o gravam no build: a imagem Docker o recebe como argumento de build. Sem ele vale o placeholder |
| `APP_URL` | endereço deste ambiente, usado nos links dos e-mails |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | credenciais do "Continuar com Google" (ver "Login com Google"). Vazias, o botão não aparece. Lidas a cada acesso: `/entrar` e os cadastros são dinâmicos por causa delas |

> **Hospedagem.** Fotos em disco local exigem um servidor com disco persistente (VPS,
> container com volume). Em plataformas sem disco próprio (Vercel e afins) as fotos se
> perderiam a cada deploy; ali, troque `mediaStorage.js` por um storage de objetos.

## Ambientes e deploy

| Ambiente | Onde | Como chega |
|---|---|---|
| Desenvolvimento | máquina de cada um: `npm run dev` + `compose.yaml` (Postgres e Mailpit) | — |
| Apresentação | build de produção na máquina de alguém, exposto por um túnel da Cloudflare (README, "Apresentar pelo túnel") | manual |

**Hoje não há servidor.** O projeto é apresentado pelo túnel, que só fica no ar enquanto
a máquina estiver ligada. A pilha de deploy (Dockerfile, `deploy/`, jobs de imagem e
deploy do CI) está pronta e desligada: liga com a variável do repositório
`DEPLOY_ENABLED=true` quando houver VPS. Foi preparada para uma `e2-micro` do Google
Cloud (x86, 1 GB, um ambiente só); `deploy.sh`, `deploy/compose.yml` e o `Caddyfile` já
aceitam a pilha `staging` para uma VPS maior (ver `deploy/README.md`).

O GitHub Actions (`.github/workflows/ci.yml`) roda os testes em todo PR e push. Com o
deploy ligado, também publica a imagem no GHCR (`ghcr.io/<repo>:sha-<commit>`,
`linux/amd64`) e entra na VPS por SSH para rodar `deploy/deploy.sh`, que aplica as migrations, troca o container e espera o
`/api/health`; se a versão nova não ficar saudável, volta para a anterior. Na VPS, o
ambiente é uma pilha Docker Compose com app e Postgres, atrás de um Caddy com HTTPS
automático. Passo a passo, backup e restauração: `deploy/README.md`.

Consequências para quem muda o código:

- **Migration compatível com a versão anterior.** Ela roda antes do app novo e fica se
  houver rollback: adicionar coluna ou tabela, sim; renomear ou apagar, só num deploy
  seguinte.
- **Uma réplica por ambiente.** Fotos em volume local e cache de páginas (ISR) dentro do
  container. Escalar exige storage de objetos e cache compartilhado.
- **Variável nova de ambiente** entra em `.env.example`, `deploy/env.example` e na
  tabela acima; segredo nunca vai para a imagem.

## SEO e metadata

Implementado na Fase 2. O objetivo é que cada página se identifique: antes, a metadata
era global e os 8 perfis de artista eram indistinguíveis para o buscador.

`src/lib/site.js` é o **único** lugar onde a URL absoluta é definida (`SITE_URL`). Não
repita o domínio em outros arquivos — o layout raiz declara `metadataBase`, então URLs
relativas de Open Graph e canonical se resolvem sozinhas.

> **`SITE_URL` vem da variável de ambiente de mesmo nome.** Sem ela vale o placeholder
> `https://feztival.example.com`. É sempre o domínio de produção, também na homologação,
> que não é indexada. No CI vem da variável `SITE_URL` do repositório.

O layout raiz define `title.template` (`%s | Feztival`): cada rota declara só o próprio
título. A landing usa `title.default`, para não duplicar a marca.

`src/lib/artistSeo.js` monta título, descrição e JSON-LD dos perfis a partir dos dados
reais. Os registros **não têm campo de biografia**, então a descrição usa só categoria,
gêneros, cidade, nota, número de avaliações e preço inicial. Não escreva texto de
marketing inventado: se faltar informação, adicione o campo no banco (migration) primeiro.

Dois cuidados na redação, que valem para textos futuros:

- A categoria abre a frase como rótulo, em vez de `é ${categoria}`. Como `category` não
  tem flexão de gênero, "Marina Santos é cantor" sairia errado, e "Samba Ivoti é pagode"
  descreveria o grupo como se fosse o gênero.
- `location` mistura bairro e cidade (`'Centro, Ivoti'`); use só a cidade.

### Rotas fora do índice

`/entrar`, `/entrar/contratante`, `/entrar/artista`, `/painel`, `/minhas-reservas` e
`/reservar/[slug]` declaram `robots: { index: false, follow: false }` na metadata, e as
mesmas rotas estão em `Disallow` no `robots.txt`. As duas coisas resolvem problemas
diferentes: o robots.txt evita o rastreamento, a metadata evita a indexação caso a URL
seja alcançada por um link.

### Sitemap

`src/app/sitemap.js` gera as 10 URLs públicas: a landing, `/explorar` e os 8 perfis.
Ficam fora as rotas privadas e também `/artistas`, que é redirect para `/explorar` —
listar as duas sinalizaria conteúdo duplicado.

Não há `lastModified`: os dados não têm data, e usar a hora do build diria ao buscador
que todas as páginas mudaram a cada deploy. Quando os dados vierem do banco e tiverem
`updated_at`, o campo passa a fazer sentido.

### Dados estruturados (JSON-LD)

Os perfis renderizam JSON-LD no servidor. O tipo depende da categoria:

| Categoria | Schema |
|---|---|
| `Banda`, `Pagode` | `MusicGroup` |
| `DJ`, `Cantor`, `Músico Solo` | `Person` (com `jobTitle`) |

Schema.org não tem tipo próprio para DJ; usamos `Person` por serem indivíduos com nome
artístico. `Samba Ivoti` é `MusicGroup` pelo nome, ainda que a categoria descreva o
gênero — não há campo que informe a formação.

A nota agregada fica dentro do `Service` ofertado, **não** no `Person`/`MusicGroup`:
schema.org não define `aggregateRating` nesses dois tipos. E não declaramos se o preço
inclui impostos, porque essa informação não existe nos dados.

`JSON.stringify` é seguido de `.replace(/</g, '\\u003c')` para evitar injeção de HTML,
conforme a documentação do Next. Hoje os dados são locais, mas na Fase 4 virão do banco.

### Open Graph

Configurado no layout raiz e herdado pelas rotas; `/explorar` e os perfis sobrescrevem
título e descrição — sem isso, um link de `/explorar` compartilhado mostraria o título
da home.

> **Não há `og:image`.** O repositório não tem arte de marca (a identidade é tipográfica,
> montada em JSX pelo `BrandLogo`) e todos os artistas têm `image: null`. Para ativar:
> coloque a arte em `public/og-default.png` (1200×630) e descomente `OG_IMAGE` em
> `src/lib/site.js`. O `twitter:card` passa de `summary` para `summary_large_image`
> automaticamente.

## Banco de dados

PostgreSQL 17, única fonte de dados do site. Só o servidor do Next se conecta a ele.

Todo o schema vive em `db/migrations/`, em arquivos `.sql` versionados. **Não crie
nem altere tabelas direto no banco** (cliente SQL, painel do provedor): mudança feita
por lá não vai para o Git, não é revisável e não se reproduz em outro ambiente.
Migration nova sempre, mesmo para um `alter table` de uma linha.

`0001_schema.sql` é o schema; `0002_catalogs.sql` traz os catálogos (gêneros, formas
de pagamento, tipos de local); `0003_google.sql` acrescenta o login com Google. Catálogo é dado de referência, não de demonstração:
sem gêneros ninguém publica perfil, então ele roda em todo ambiente — ao contrário do
seed.

### Tabelas

| Tabela | Papel |
|---|---|
| `users`, `sessions`, `auth_tokens` | Contas, sessões abertas e tokens enviados por e-mail (ver "Autenticação e escrita") |
| `google_signups` | Quem voltou do Google sem conta, por 30 minutos, até completar o cadastro |
| `profiles` | Estende `users` 1:1. A PK **é** o `users.id` |
| `artists` | Cadastro artístico. `slug` único alimenta `/artista/[slug]` |
| `genres`, `artist_genres` | Catálogo de gêneros e o vínculo N:N |
| `artist_media` | Fotos, áudios e vídeos do portfólio |
| `artist_services` | Serviços ofertados, com preço e duração |
| `availability` | Exceção da rotina numa data: folga ou horário especial (ver "Agenda") |
| `bookings` | Propostas de contratação e seu ciclo de vida |
| `reviews` | Uma avaliação por reserva (`booking_id` é único) |
| `payment_methods` + `artist_payment_methods` | Formas de pagamento aceitas |
| `venue_types` + `artist_venue_types` | Tipos de local que o artista atende |
| `artist_service_areas` | Cidades atendidas (o resumo em texto fica em `artists.service_area_summary`) |
| `artist_infrastructure` | O que o artista leva, negocia ou exige do local |
| `artist_weekly_hours` | Horário recorrente por dia da semana |

As cinco últimas nasceram de uma varredura nos componentes: eram estruturas escritas no
JSX, iguais nos 8 perfis, que o artista vai declarar no cadastro. Catálogo mais vínculo
N:N para listas fechadas que ele seleciona; tabela direta para o que ele escreve.

**`artist_weekly_hours` não é `availability`.** A primeira é a rotina ("sextas, 21h às
3h"), a segunda é a exceção de uma data específica ("dia 15 estou de folga", "dia 20 toco
das 19h às 23h"). Não confunda as duas. As regras completas estão em "Agenda".

Decisões que não se leem no schema:

- **Não existe coluna `role` em `profiles`.** Quem tem linha em `artists` é artista, e a
  mesma pessoa pode contratar e ser contratada. Não introduza um campo de papel.
- **`artists.slug` é imutável na prática.** A URL já está publicada e no sitemap; mudar
  um slug quebra o que o buscador indexou. Há CHECK de formato, mas a imutabilidade é
  responsabilidade da aplicação.
- **`base_price` é nullable com `price_on_request`**: o artista escolhe entre exibir
  valor ou "sob consulta". A exigência de ter um dos dois vale **só para perfis
  publicados** — rascunho pode ficar incompleto enquanto é preenchido.
- **`artists.profile_id` tem índice NÃO único**, de propósito. Se um perfil pode ter mais
  de um cadastro (atuar como DJ solo e também integrar uma banda) é decisão de produto
  ainda aberta. Adicionar a restrição depois é trivial; removê-la com dados duplicados
  já existentes, não.
- **`agreed_price`, `platform_fee` e `artist_payout` são gravados na reserva**, não
  derivados do serviço em tempo de leitura. Se o artista mudar o preço depois, o
  histórico e o repasse já acordado não mudam junto. A comissão é de 5%, aplicada no
  aceite.
- **`updated_at` com trigger compartilhado** (`set_updated_at`) nas tabelas mutáveis.
  Também é o campo que permite preencher o `lastModified` do sitemap, hoje ausente.
- **`artists.color`** guarda o token `--artist-color`, usado em seis componentes. É
  identidade do artista, não decoração aleatória.
- **`artists.view_count`** é contador simples, incrementado por `recordArtistView` ao
  abrir o perfil, no máximo uma vez por visitante a cada 24h (cookie `fz_view_<slug>`).
  Na época do Supabase isso passava pela função `increment_artist_view_count`, que uma
  migration aplicada fora do Git apagou: o erro era ignorado e a contagem não andava.
  Hoje é um `UPDATE` direto. Sem histórico por data, não há como calcular variação
  mensal — o painel perdeu o "↑ 18% este mês".
- **`artist_services.price` é valor absoluto**, não um delta sobre `base_price`. A
  interface antiga usava `priceAdjustment`; a modelagem do banco venceu.

### As duas regras de negócio que vivem no banco

Por decisão explícita, **apenas duas** regras de negócio são impostas pelo banco. Todo o
resto fica na aplicação. O critério: lógica no banco é invisível para quem lê só o
JavaScript, então só entra onde o erro custa dinheiro ou confiança.

**1. `enforce_booking_amounts_immutable`** — trigger `before update` em `bookings`.

Enquanto a reserva está `pending`, os três valores financeiros podem ser ajustados
(negociação). No instante em que ela sai de `pending`, ficam congelados: qualquer
`UPDATE` que tente alterá-los levanta exceção.

Existe porque esses campos são a base do repasse ao artista. Regra só na aplicação
protege contra erro; constraint no banco protege contra tudo, inclusive código futuro
que atualize `bookings` por um caminho que ninguém previu.

A comparação usa `is distinct from`, e não `<>`: com `<>`, qualquer comparação
envolvendo `NULL` resulta em `NULL` em vez de `true`, e a alteração passaria sem ser
detectada.

**2. `enforce_booking_status_transition`** — trigger `before update` em `bookings`.

Valida o fluxo:

```
pending   -> accepted | declined | cancelled
accepted  -> confirmed | cancelled
confirmed -> completed | cancelled
```

`completed`, `declined` e `cancelled` são **terminais**. Uma reserva nunca retrocede de
estado nem sai de um desfecho definitivo.

Existe porque uma reserva que volta de `completed` para `pending` destrói a confiança no
histórico — e no repasse já calculado.

Os dois triggers são cobertos por `db/tests/booking_triggers_test.sql` (`npm run db:test`).

### Autorização

Não há RLS. O banco só é acessível pelo servidor do Next, e **quem decide quem lê e
grava o quê é o código de `src/lib`**, sempre a partir do usuário da sessão
(`getCurrentUser`), nunca de um id vindo do formulário.

A regra para escrever código novo: **a checagem de permissão vai dentro da própria
query**, no `WHERE` do `UPDATE`/`DELETE` ou no `SELECT` do `INSERT ... SELECT`. Assim a
checagem e a escrita são uma coisa só, sem janela entre "conferir" e "gravar". Nada
afetado = sem permissão. Exemplos: `updateBookingStatus`, `createReview`,
`answerQuestion`, `removeArtistPhoto`.

O que antes eram policies, e onde vive agora:

| Regra | Onde |
|---|---|
| Público só vê artista `is_published` (e o que pende dele) | toda query de `artistQueries.js` |
| `profiles` não é público: nome e WhatsApp só para o próprio e para a outra parte da reserva; o contratante só recebe o WhatsApp do artista depois do aceite (`accepted`/`confirmed`) | `fetchArtistDashboard`, `fetchClientBookings`, `/api/session` |
| Reservas: cada um vê só as em que é contratante ou dono do artista | `bookingQueries.js` |
| Proposta nasce `pending`, em nome de quem está logado | `createBooking` |
| O artista aceita, recusa, confirma, conclui e cancela; o contratante **só cancela** | `updateBookingStatus` |
| Avaliação: só o contratante, só reserva `completed`, uma vez, **imutável** (não existe action de editar nem apagar) | `createReview` + unique de `reviews.booking_id` |
| Pergunta só em artista publicado e em nome próprio; resposta só do dono, uma por pergunta | `questionActions.js` + unique de `answers.question_id` |
| Perfil, listas e fotos só do próprio artista | `profileActions.js` (o artista é sempre `findOwnArtist(user.id)`) |
| Catálogos não têm escrita pela aplicação | só por migration |

A separação de papéis em `updateBookingStatus` é o ponto mais sensível: os triggers
validam *se a transição é legal*, a action controla *quem pode dispará-la*. Sem essa
separação o contratante marcaria a própria reserva como `completed` — transição
válida, papel errado.

A nota pública vem de `artist_review_summary()` (média e contagem) e
`artist_reviews(slug)` (nota, comentário, tipo de evento e data). Elas existem porque a
nota deriva de `bookings`, que guarda endereço, valores e mensagens — e o público não
deve ver nada disso. Nenhuma devolve quem avaliou nem outro dado da reserva.

Coberto por `tests/flows.test.mjs` (`npm test`), que chama as Server Actions de verdade
com três usuários e tenta, entre outras coisas, aceitar como contratante, cancelar como
terceiro, avaliar antes da conclusão e responder pergunta de outro artista.

### Seed

`db/seed.sql` popula os 8 artistas que viviam no antigo `src/data`, **preservando os
slugs exatos** — as URLs já estão no sitemap.

É dado de demonstração, identificável de duas formas: e-mails em
`@seed.feztival.local` (domínio reservado, nunca será real) e UUIDs fixos começando em
`5eed0000` / `5eed1111`. As contas têm `password_hash = '!'`, que não corresponde a
nenhuma senha: ninguém entra nelas. As exceções são as duas contas de teste do fim do
arquivo, com a senha `feztival123` (listadas no README): `dj-kauan@seed.feztival.local`
(artista) e `contratante@seed.feztival.local` (contratante). Para remover
tudo, sem risco de tocar em cadastro legítimo:

```sql
delete from users where email like '%@seed.feztival.local';
```

O seed é idempotente (`on conflict do nothing`) e **não deve rodar em produção com
cadastros reais**.

### Campos sem equivalente no antigo src/data

O seed deixa nulo o que não tem origem, em vez de inventar. Não preencha esses campos com
dado plausível:

| Campo | Por que está nulo |
|---|---|
| `profiles.full_name`, `phone` | `src/data` só tem nome artístico, que pertence a `artists.stage_name` |
| `artists.bio_short`, `bio_long` | Os registros não têm biografia |
| `artists.cover_url` | Todos os artistas têm `image: null` |
| `artist_media` | Não há mídia declarada (as fotos do seed são as de `public/images`) |

A agenda do seed é de demonstração e relativa ao dia em que ele roda: na semana seguinte
há folgas, um horário especial e um show aceito do DJ Kauan, e a Banda Quartel fica sem
rotina (aparece em "Agenda não informada" na busca por data).

> **`full_name` e `phone` precisam ser obrigatórios no formulário de cadastro real:**
> artista sem nome e sem telefone não é contratável, e WhatsApp é o canal de contato
> efetivo no Brasil. As colunas são nullable de propósito — o seed não tem esses dados, e
> um cadastro em rascunho também não teria — então a obrigatoriedade é da aplicação, não
> da coluna.

**`distanceKm` de `src/data` não tem equivalente no banco, e não deve ganhar um.** É a
distância do artista até quem está olhando: um cálculo entre duas localizações, não um
atributo do artista. Quando a busca por proximidade entrar, vira cálculo em tempo de
query. `artists.service_radius_km` é outra coisa — o raio que o artista aceita atender —
e está nulo porque `src/data` não informa isso.

**`rating` e `reviews` também não entram no banco.** No schema a nota deriva de `reviews`
amarradas a `bookings` reais, e reproduzir "4,9 em 87 avaliações" exigiria inventar 87
reservas. Artista semeado começa sem avaliação.

Isso tem consequência visível quando o front conectar ao banco. `rating` aparece hoje em
7 lugares: o card do catálogo, o modal de prévia, três pontos do perfil, o resumo do
formulário de proposta, e a ordenação do `/explorar` — cuja opção padrão
("Recomendados") é `rating × reviews`. Além disso, a meta description e o
`aggregateRating` do JSON-LD usam os dois campos. Todos os usos chamam
`artist.rating.toFixed(1)` **sem verificação de nulo**, então a página quebra se o campo
vier vazio.

Decisões já tomadas para quando isso for tratado:

- Artista sem avaliação exibe **"Novo na plataforma"**, não "Sem avaliações" — mesma
  informação, enquadramento que não penaliza quem está começando.
- O `aggregateRating` do JSON-LD é **omitido** quando não há avaliação. `aggregateRating`
  sem avaliação é dado inválido, e o buscador pode penalizar.
- A ordenação "Recomendados" passa a ser **aleatória com semente diária**: ordem
  embaralhada, mas estável dentro do mesmo dia, para o visitante não ver o catálogo
  pulando entre navegações.

  Num marketplace, ordem de exibição é distribuição de oportunidade. Os outros critérios
  disponíveis foram descartados: nota não existe (ver acima), data de cadastro trava
  vantagem permanente para quem chegou primeiro, e proximidade exigiria coordenadas que
  não temos. Com 8 artistas e nenhum lançamento, o que importa é que ninguém fique
  invisível — artista que nunca aparece nunca é contratado, nunca é avaliado, e nunca
  sobe.

  É **decisão de partida**, a ser revista quando houver avaliações e volume real.

  Ao implementar, atenção a dois detalhes:

  - A semente tem de vir da **data**, não de `Math.random()` por requisição, senão a
    ordem muda a cada navegação e o catálogo "pula".
  - Embaralhar durante a renderização quebra a hidratação: servidor e cliente
    produziriam ordens diferentes. Ordene **no servidor** (na query ou no Server
    Component) e entregue a lista já embaralhada, ou derive a ordem de um valor que os
    dois lados calculem igual. Em rota estática, a "data" congelaria no momento
    do build; `/explorar` é renderizada a cada acesso, então a semente vira à meia-noite.

### Leitura de dados nas telas

As queries ficam em `src/lib/artistQueries.js` e rodam em **Server Component**. A view
correspondente segue Client Component e recebe os dados por prop — o mesmo padrão que a
migração adotou nos perfis.

`toArtist` e `toArtistDetail` convertem a linha do banco para a forma que as telas já
consumiam. Isso mantém os componentes iguais e concentra num só lugar o que muda quando
o schema muda.

A listagem (`ARTIST_LIST_COLUMNS`) traz só o que o cartão e o modal de prévia precisam;
o perfil (`ARTIST_DETAIL_COLUMNS`) traz tudo em **uma consulta com joins**, para não
disparar uma cascata de requisições.

Toda leitura de `artistQueries.js` filtra `is_published = true`. Não há RLS por trás
para barrar um esquecimento: **não remova esse filtro nem crie leitura pública sem ele.**

As listas de cada artista (gêneros, serviços, fotos, horários...) vêm agregadas em JSON
(`json_agg`) na mesma consulta, já na ordem de exibição. `db.js` converte `date` para
`'AAAA-MM-DD'`, `timestamptz` para string ISO e `numeric` para `number` — a forma que
as telas já consumiam.

### Campos vazios na interface

O banco permite ausência onde `src/data` sempre tinha valor. `src/lib/artistDisplay.js`
centraliza o tratamento; use-o em vez de repetir a condicional:

- Sem avaliação → **"Novo na plataforma"** (não "Sem avaliações": mesma informação,
  enquadramento que não penaliza quem começa)
- Sem preço → **"Sob consulta"**
- Sem serviços → a linha de duração é **omitida**
- Listas vazias → a seção correspondente é **ocultada**, não preenchida com texto

> **Nunca chame `.toFixed()` ou `.toLocaleString()` direto num campo do banco.**
> `null.toFixed(1)` lança `TypeError` e derruba o componente inteiro, não só o trecho.
> Uma varredura encontrou 11 usos desprotegidos antes de o banco entrar — o pior deles,
> `artist.price + service.priceAdjustment`, não quebrava: exibia um preço inventado.

### Textos removidos, e por quê

Estes textos existiam escritos no JSX, iguais para os 8 artistas, e **foram removidos de
propósito**. Se alguém os reintroduzir sem dado por trás, precisa saber que foi decisão:

| Texto | Por que saiu |
|---|---|
| Dois depoimentos ("Carolina M.", "Rafael T.") | Avaliações inventadas exibidas como reais |
| "Disponível esta semana" | Nenhum dado de agenda sustentava. Voltou como selo de disponibilidade na busca por data, agora calculado da agenda real |
| "Responde em até 2 horas" / "Resposta média" | Contratante forma expectativa; se o artista some por três dias, quem perde credibilidade é a plataforma |
| Contagens de categoria (240, 89, 52) | Números fictícios; agora vêm do banco |
| "Melhor avaliação" na ordenação | Sem nota, não reordenava nada |
| Filtro de distância | Dependia de `distanceKm`, que não existe no banco |

A classe `.artist-result-card__available` voltou a ser usada pelo selo de
disponibilidade (`AvailabilityBadge`), que só aparece com data escolhida e dado real.

## Autenticação e escrita

### Sessão

Autenticação própria, em `src/lib/auth.js`:

- **Senha:** scrypt (N=2^15, r=8, p=3, parâmetros do OWASP), sal por senha, formato
  `scrypt$N$r$p$sal$hash` em `users.password_hash`.
- **Sessão:** token aleatório de 32 bytes no cookie `fz_session` (httpOnly, SameSite=Lax,
  Secure em produção). O banco guarda **só o SHA-256** do token em `sessions`: um
  vazamento da tabela não abre sessão de ninguém. Vale 30 dias e desliza: passada a
  metade, ganha mais 30.
- **`getCurrentUser()`** devolve `{ id, email }` ou null, memorizado por requisição
  (`React.cache`). É a única fonte de "quem está logado" no servidor.
- Server Actions têm proteção de CSRF do próprio Next (conferência de `Origin`). Escrita
  nova vai em Server Action, não em Route Handler `POST` sem essa conferência.

Não há proxy/middleware: sem token de terceiros para renovar, ele não tinha mais
função. Server Component não grava cookie, então ali a renovação da sessão atualiza só
a linha do banco; o cookie é renovado na próxima Server Action.

**O layout raiz não lê cookies, de propósito.** Ler a sessão ali tornaria todas as
rotas dinâmicas e o prerender dos perfis — o motivo da migração para Next — se
perderia. Por isso o usuário do Header é carregado no navegador: o `AuthContext`
consulta `GET /api/session`, e as telas de login chamam `refresh()` do contexto antes
de navegar. Sair é a Server Action `signOut`, que apaga a sessão no banco.

### Contas

`signUp` cria, **numa única transação**, a linha de `users`, a de `profiles` e, no
cadastro de artista, o rascunho em `artists` (`createAccountRows`): ou a conta nasce
inteira, ou não nasce. Em seguida envia o link de confirmação. Sem confirmar o e-mail
não há login; o link (`/auth/confirm?token=...`, válido por 24h, uso único) marca
`email_verified_at`, abre a sessão e leva o usuário para a área dele.

Cadastro com e-mail já **confirmado** é recusado. Com e-mail cadastrado e **nunca
confirmado**, o novo cadastro substitui o anterior — ninguém provou ser dono daquele
e-mail — e o link antigo deixa de valer.

Depois do cadastro a tela vai para `/entrar?confirme=1`, que mostra a quem o link foi
enviado (o e-mail vem do cookie httpOnly `fz_pending_confirmation`, apagado quando a
conta é confirmada ou entra) e oferece "Reenviar link". O mesmo botão aparece no erro
de login de conta não confirmada (`signIn` devolve `unverified: true`).
`resendEmailConfirmation` responde sempre igual, exista ou não o cadastro pendente,
gera no máximo um link por minuto e invalida o anterior. Sem `SMTP_URL` em
desenvolvimento (`mailGoesToTerminal`), o aviso diz que o link está no terminal.

O formulário envia `signupAs`, que é só a intenção do cadastro, **não** um papel. Quem
tem linha em `artists` vai para `/painel`; os demais, para `/minhas-reservas`.

Todo cadastro exige nome completo e WhatsApp — é por ele que as partes se falam depois
do aceite. Contas antigas sem telefone informam o WhatsApp no formulário de proposta
(`createBooking` grava se o perfil estiver sem). O cadastro de artista exige também
nome artístico e categoria. O
slug é gerado uma única vez, a partir do nome artístico; em colisão recebe um sufixo
curto. O artista nasce com `is_published = false`.

Login: 5 senhas erradas seguidas travam o login daquele e-mail por 15 minutos. Para
e-mail inexistente o servidor calcula um hash de mentira, para o tempo de resposta não
revelar quais e-mails estão cadastrados.

`?next=` só aceita caminho interno (`safeNextPath`): `//site.com` e URLs absolutas são
descartados, para o login não virar redirecionamento aberto.

### Login com Google

"Continuar com Google" aparece em `/entrar` e nos dois cadastros quando
`GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` estão definidas. OAuth 2.0 / OpenID Connect
com code + PKCE, sem biblioteca (`src/lib/googleAuth.js`):

1. `/auth/google` sorteia state, nonce e verificador PKCE, guarda-os no cookie httpOnly
   `fz_google_oauth` (10 minutos) e redireciona ao Google. `?como=contratante|artista`
   vem das telas de cadastro; `?next=` passa por `safeNextPath`.
2. `/auth/google/callback` confere o state, troca o code pelo ID token direto com o
   Google (servidor a servidor, por isso a assinatura não é conferida — OIDC Core
   3.1.3.7) e confere emissor, audiência, validade, nonce e `email_verified`.
3. A conta é reconhecida por `users.google_sub` (o `sub` do Google), não pelo e-mail.
   Sem vínculo, um e-mail **confirmado** igual vincula a conta e entra; um cadastro por
   senha **nunca confirmado** é apagado, como em `signUp`.
4. Sem conta, a pessoa vai a `/cadastro/completar` (cookie `fz_google_signup`, linha em
   `google_signups`, 30 minutos) e informa o que o Google não dá: WhatsApp, termos e,
   para artista, nome artístico e categoria. `completeGoogleSignup` cria a conta já
   confirmada, sem senha, e abre a sessão.

Conta sem senha (`password_hash` nulo) recebe em `signIn` o aviso para usar o Google
ou criar uma senha em "Esqueci minha senha". Falhas voltam a `/entrar?erro=google…`.

No Google Cloud Console, o cliente OAuth é do tipo "Aplicativo da Web", com os URIs de
redirecionamento `http://localhost:3000/auth/google/callback` e o do domínio de
produção. Os escopos são só `openid`, `email` e `profile`. Atrás de um proxy que termina o HTTPS, o
endereço de volta sai de `X-Forwarded-Proto`/`X-Forwarded-Host` (`publicOrigin`): o proxy
precisa enviá-los, senão o Google recusa com `redirect_uri_mismatch`.

### Recuperação de senha

Três passos, com o mesmo visual de antes:

1. `requestPasswordReset` envia um código de 6 dígitos (válido por 15 minutos). A
   resposta é sempre a mesma, exista ou não a conta; um segundo pedido em menos de 1
   minuto não envia outro e-mail.
2. `verifyRecoveryCode` confere o código. Certo, troca-o por uma autorização de 15
   minutos, guardada no cookie httpOnly `fz_password_reset`. Na quinta tentativa errada
   o código é descartado.
3. `updatePassword` consome a autorização, grava a senha nova e **encerra todas as
   sessões** do usuário; a tela seguinte pede login com a senha nova. Concluir a
   recuperação também prova a posse do e-mail, então a conta passa a confirmada.

`RESET_CODE_LENGTH` (`accountActions.js`) e `CODE_LENGTH` (`PasswordRecovery.jsx`)
precisam ser iguais.

### Propostas e reservas

O formulário pede endereço, cidade e nome do local (opcional) em campos separados;
`createBooking` valida cada um e grava a junção em `event_location`
(`joinEventLocation`, em `bookingDisplay.js`). Data e horário passados são barrados no
campo (data antes de hoje, ou horário já passado quando a data é hoje, no fuso de São
Paulo) e a data também no servidor.

A duração é obrigatória na proposta. Artista com duração cadastrada nos serviços oferece
essas opções, com a primeira marcada. Sem nenhuma, o formulário mostra `SERVICE_DURATIONS`
sem nada marcado, e `createBooking` recusa outro valor. A opção "6h+" fica gravada como
360 minutos (`OPEN_ENDED_DURATION`) e não tem horário de término: `eventEnd` devolve null.

Show pode atravessar a meia-noite: a reserva guarda só início e duração, e
`formatEventTimeRange` mostra "23h às 02h do dia seguinte" no formulário, na revisão, no
painel e em "Minhas reservas". No horário de atendimento do artista
(`artist_weekly_hours`), `closes_at` menor que `opens_at` quer dizer que o expediente
termina na madrugada seguinte (migration `0004`); só início igual ao fim é recusado.

`createBooking` grava a proposta como `pending`, com `agreed_price` igual à estimativa
exibida (preço do serviço da duração escolhida, ou `base_price`, ou nulo; para hoje, com
+10%). No aceite o artista informa o valor final, e `updateBookingStatus` grava junto a
comissão (5%) e o repasse — depois disso o trigger congela os três valores. As regras de
agenda da proposta e do aceite estão em "Agenda".

### Agenda

Funcionalidade de **busca por data** (`/explorar`), **calendário no perfil** e **agenda do
artista** (`/painel/agenda`). Modelo: **rotina semanal + exceções por data**.

- **Rotina** (`artist_weekly_hours`): a base, editada em "Meu perfil".
- **Exceção** (`availability`, migration `0005`): data sem linha segue a rotina;
  `is_available = false` é folga; `is_available = true` com `opens_at`/`closes_at` é
  horário especial só naquele dia (vale também num dia sem rotina). `closes_at` menor que
  `opens_at` termina na madrugada seguinte. O CHECK `availability_times_consistent`
  garante que folga não tem horário e horário especial tem os dois.
- **Ocupação**: só reservas `accepted` e `confirmed`. Cada show ocupa do início ao fim com
  1h de folga antes e depois (`BOOKING_BUFFER_MINUTES`); "6h+" conta como 8h; reserva sem
  horário ocupa o dia. `pending` não ocupa — aparece só para o artista, como "procurado".
- **Faixa livre** menor que 1h (`MIN_FREE_SLOT_MINUTES`) não conta.
- **Antecedência**: o show precisa começar pelo menos 3h depois de agora
  (`LEAD_MINUTES`), contado no fuso de São Paulo e atravessando a meia-noite.
- **Mesmo dia**: proposta com data de hoje leva **+10%**, arredondado para o real inteiro
  (`SAME_DAY_SURCHARGE_RATE`, `applySameDaySurcharge`), e o acréscimo **fica com o
  artista**. A comissão de 5% incide sobre o total. `bookings.same_day` marca essas
  reservas (selo "Mesmo dia" no painel e em "Minhas reservas"); é informativo, não regra
  de banco.

**Onde mora cada coisa:**

| Peça | Arquivo |
|---|---|
| Motor (puro, cliente e servidor): janela do dia, faixas livres, estado do dia, `fitsAt`, próximas datas | `src/lib/availability.js` |
| Agenda pública de cada artista (`artist.agenda`) | `toPublicAgenda` em `artistQueries.js` |
| Agenda do dono, com shows e propostas | `agendaQueries.js` (`fetchArtistAgenda`) |
| Escrita da agenda (`routine`, `off`, `custom`, até 120 dias por vez) | `agendaActions.js` (`setAgendaDays`) |
| Regras na proposta e no aceite | `bookingActions.js` (`loadAgendaAround`, `isDayOff`) |
| Calendário, seletor de data, selo, próximas datas | `src/components/Calendar`, `DatePicker`, `AvailabilityBadge`, `NextFreeDates` |
| Agenda do dia no perfil: duração e grade de horários de início | `src/views/ArtistProfile/DayTimeline.jsx` |

**Privacidade.** O público vê **só as faixas livres**. As reservas cruas (`agenda_busy`)
são lidas no servidor apenas para calcular, em `bookedDaysFrom`, as faixas livres dos dias
com show, e nunca saem de `artistQueries.js`. Não exponha horário, tipo ou contratante
de reserva em leitura pública. `tests/flows.test.mjs` confere isso.

**Regras no servidor** (não só na interface):

- `createBooking` recusa folga declarada (campo `date`), choque com show aceito ou
  confirmado (campo `time`) e antecedência menor que 3h (campo `time`); o retorno traz
  `field` para o formulário marcar o campo certo. **Fora da janela da rotina não é
  recusado**: o artista pode aceitar mesmo assim, e o formulário só avisa. Artista sem
  agenda declarada não é checado.
- `updateBookingStatus`, ao aceitar e ao confirmar, trava o artista (`select ... for
  update`) e recusa se outro show aceito ou confirmado ocupa o horário. Isso fecha a
  corrida de dois aceites simultâneos sem criar regra nova no banco.
- Folga sobre um show já aceito é permitida (`setAgendaDays` devolve `warning`): o show
  continua até ser cancelado.

**Cache.** Perfil e `/explorar` têm ISR de 1h. `revalidateArtistPages`
(`revalidateArtist.js`) tira do cache perfil, proposta, catálogo e áreas do artista
quando o perfil muda, quando a agenda muda e quando uma reserva muda de status.

**"Hoje" nas páginas estáticas.** Perfil, `/explorar` e `/reservar` são estáticos: o
"hoje" e a antecedência são calculados **no navegador, depois de montar**
(`useSaoPauloNow`). Antes disso o calendário mostra um espaço reservado. Não calcule
"hoje" no render do servidor dessas páginas — congelaria a data do build e quebraria a
hidratação. `/painel/agenda` é dinâmica e recebe `today` do servidor.

**Busca por data no `/explorar`.** Barra do hero com O quê · Quando · Horário · Onde
(`ExploreSearchBar.jsx`). Os campos da barra são um **rascunho**: a grade só muda ao clicar
em "Buscar" (ou Enter), e o botão ganha destaque enquanto há mudança não aplicada. Os
filtros da lateral continuam valendo na hora; no topo deles fica o botão em destaque
"Disponível hoje +10%" e, como grupo igual aos outros, "Data do evento" (amanhã, sábado e
calendário). Estado em `?data=` (`hoje` ou `AAAA-MM-DD`) e `?hora=`. Com data, a lista
mostra quem está livre (com horário, quem comporta o show mais curto que oferece começando
naquela hora); quem não informou agenda vai para a seção "Agenda não informada", no fim;
ocupado, de folga ou fora do horário sai. Sem ninguém livre, sugere os dias próximos com
mais artistas livres, respeitando os outros filtros.

As Server Actions **são a proteção de papel** (ver "Autorização"): quem pode disparar
cada status está no `WHERE` do `UPDATE`. Transição e valores continuam com os triggers;
não duplique essas duas regras no JavaScript.

O contratante avalia uma reserva `completed` uma única vez (`createReview`), em
"Minhas reservas". O perfil público só lista as avaliações; não há formulário ali.

### Editor de perfil (`/painel/perfil`)

`saveArtistProfile` grava o cadastro do artista do usuário logado — o formulário não
envia id de artista. O slug não é editável.

Tudo é gravado **numa transação**: ou o perfil inteiro é salvo, ou nada muda. As listas
são sincronizadas **por diferença** (apaga o que saiu, grava o que entrou), e não
apagando tudo para regravar, porque serviços e itens de estrutura precisam manter o id:
`bookings.service_id` aponta para o serviço escolhido na proposta.

Publicar exige cidade, ao menos um gênero e preço ou "sob consulta". O banco só impõe a
última; as duas primeiras são da aplicação, porque sem elas o artista não aparece na
busca nem no filtro. Horário semanal sem nenhum dia marcado é tratado como não
declarado (as linhas são apagadas), em vez de "não atende" nos sete dias.

Ao salvar, o perfil, o formulário de proposta, `/explorar` e o sitemap são revalidados.

### Perguntas públicas

O formulário "Pergunte antes de contratar" do perfil chama `askQuestion`
(`questionActions.js`). A página é estática e não sabe quem está vendo, então sem
login a action devolve `needsAuth` e o formulário oferece o acesso, voltando ao
perfil. Não é possível perguntar ao próprio perfil. A pergunta aparece no perfil na
hora, sem o autor (`profiles` não é público).

O artista responde em `/painel`, na seção "Perguntas sem resposta"
(`answerQuestion`). A resposta é única por pergunta (unique em `answers.question_id`)
e pública; só o dono do artista consegue inserir — a condição está no próprio
`INSERT ... SELECT`.

### Fotos

Foto principal (`artists.cover_url`) e galeria (`artist_media`, tipo `photo`, até 12)
são enviadas na seção "Fotos" do editor, que fica **fora** do formulário: cada envio ou
remoção vale na hora.

- Antes do envio, `prepareImage` (navegador) reduz a foto a 2000 px e regrava como JPEG.
  Isso mantém o arquivo abaixo de 5 MB e **descarta o EXIF, inclusive o GPS** — não
  remova esse passo.
- A foto vai num `FormData` para `setArtistCover` / `addArtistPhoto`. O limite de corpo
  das Server Actions foi elevado para 6 MB em `next.config.js` por causa disso.
- O servidor (`mediaStorage.js`) confere tamanho e que o conteúdo **é** JPEG (pelos
  bytes, não pelo nome), grava em `MEDIA_DIR/<artists.id>/<uuid>.jpg` e registra no
  banco. Se o registro falhar, o arquivo recém-gravado é apagado. O caminho é sempre
  gerado no servidor, nunca vem do navegador.
- As fotos são servidas por `/media/[artistId]/[file]` (Route Handler), com cache
  permanente: cada arquivo tem nome único e nunca é regravado. O caminho é validado
  antes de tocar no disco, para um `../` não escapar da pasta.
- Trocar ou remover uma foto apaga o arquivo antigo. Foto principal antiga que era link
  externo é só desvinculada.
- O limite de 12 fotos é conferido no próprio `INSERT`.

### Formulários

Os formulários com Server Action usam `onSubmit` via `useActionSubmit`, e não
`<form action={...}>`: com `action`, o React 19 limpa os campos ao fim do envio, e um
login com senha errada apagaria o e-mail digitado.

## Fases seguintes da migração

A Fase 1 cobriu apenas estrutura e rotas. Não junte fases: cada uma tem um tipo de erro
diferente, e misturá-las dificulta identificar a origem do problema.

| Fase | Escopo |
|---|---|
| 2 | ~~SEO: `metadata` por rota, Open Graph, sitemap, JSON-LD~~ — concluída |
| — | ~~Banco de dados: schema, RLS e seed no Supabase~~ — concluída |
| — | ~~Conectar as telas públicas ao banco, em Server Components~~ — concluída |
| — | ~~Autenticação e escrita: login, cadastro, propostas, painel e reservas~~ — concluída |
| — | ~~Editor de perfil, privacidade de `profiles` e nota pública~~ — concluída |
| — | ~~Upload de fotos (Supabase Storage): foto principal e galeria~~ — concluída |
| — | ~~Backend próprio: Postgres puro, autenticação própria e fotos em disco, no lugar do Supabase~~ — concluída |
| a seguir | Pagamentos: Route Handlers para Pagar.me e webhooks |

A ordem original previa Server Components antes do Supabase. O banco veio primeiro, sem
tocar no front — as duas coisas passam a acontecer juntas na fase seguinte, já que ler do
banco em Server Component é o mesmo trabalho.

A ordem importou: os campos vazios foram tratados **antes** de trocar a fonte de dados,
ainda lendo de `src/data`. Fazer o inverso significaria depurar erro de query e erro de
campo nulo ao mesmo tempo.

Pendências abertas da Fase 1:

- Verificação visual do lightbox da galeria em `/artista/[slug]` (só monta no clique).
- 5 imagens órfãs em `src/images/` (`1.svg`, `band-gig.jpg`, `frat-party.jpg`,
  `house-band.jpg`, `house_party_band.jpg`) não são referenciadas por nenhum código;
  já era assim antes da migração.
Pendências abertas:

- **A métrica "Perfil X% completo" saiu do painel.** Não havia critério definido; o
  painel mostra só se o perfil está publicado ou em rascunho.
- **`Samba Ivoti` aparece como "Banda"**, não "Pagode": o enum tem 3 categorias e
  `Pagode` mapeia para `band`. O gênero segue correto no perfil e no filtro.
- `rating` e `reviews` não são colunas: vêm de `artist_review_summary` — ver a interface e o
  SEO na seção do banco.
- Se um perfil pode ter mais de um cadastro de artista segue em aberto.
- O antigo projeto no Supabase ainda existe e deve ser pausado ou apagado no painel
  dele: não é mais usado por nada.

Pendências abertas da Fase 2:

- `SITE_URL` é placeholder até o domínio real existir.
- Sem `og:image`, à espera da arte de marca.
- `next/font` e a decisão sobre DM Sans seguem em aberto — não entraram na Fase 2,
  que se limitou a metadata.
- Os artistas do seed não têm biografia, o que limita as descriptions a dados
  factuais.

## Momento do projeto

O fluxo central está ligado ao banco: explorar, cadastrar, enviar
proposta, aceitar, confirmar, concluir e avaliar, com fotos enviadas pelo artista. O que
falta para lançar são os pagamentos. A landing institucional e a página de exploração
devem deixar clara a diferença entre conhecer a empresa e usar o marketplace.
