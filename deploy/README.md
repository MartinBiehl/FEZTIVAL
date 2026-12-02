# Deploy na VPS

> **Ainda não há VPS.** Hoje o projeto é apresentado por um túnel da Cloudflare (README,
> "Apresentar pelo túnel"), e os jobs de imagem e deploy do CI estão desligados. Este
> guia vale quando houver servidor: siga-o e ligue `DEPLOY_ENABLED=true`.

A configuração prevê **um ambiente só** (produção), numa máquina `e2-micro` do plano
gratuito do Google Cloud: o app e o Postgres em containers, atrás de um Caddy que cuida
do HTTPS.

```text
Internet ──443──> Caddy (edge/) ──> production-app ──> Postgres
```

O GitHub Actions (`.github/workflows/ci.yml`) testa, publica a imagem no GHCR e entra na
VPS por SSH para rodar `deploy.sh`:

| Evento | Resultado |
|---|---|
| Pull request | Testes |
| Push na `main` | Testes; com `DEPLOY_ENABLED=true`, também imagem e deploy em produção |

`deploy.sh` baixa a imagem, aplica as migrations, troca o container e espera o
`/api/health`. Se a versão nova não ficar saudável, volta para a anterior. Por isso uma
migration precisa funcionar também com a versão anterior do app: adicionar coluna ou
tabela, sim; renomear ou apagar, só num deploy seguinte, quando nada mais a usa.

> **Homologação.** A `e2-micro` tem 1 GB de RAM, que comporta um ambiente. `deploy.sh`,
> `compose.yml` e o `Caddyfile` (bloco comentado) já aceitam a pilha `staging`: numa VPS
> maior, crie `staging.env`, descomente o bloco do Caddy e faça o `ci.yml` mandar a
> `main` para `staging` e uma tag `v*` para `production`, com aprovação.

## Criar a VPS no Google Cloud (plano gratuito)

O gratuito cobre **uma** `e2-micro` por mês, só nas regiões dos EUA, com 30 GB de disco
padrão. O IP externo da máquina gratuita não é cobrado. Confira os limites atuais em
https://cloud.google.com/free/docs/free-cloud-features#compute antes de criar.

1. **Conta:** https://console.cloud.google.com, com conta Google pessoal; pede cartão
   só para verificação. Crie um projeto (ex.: `feztival`).
2. **Alerta de gasto:** Faturamento › Orçamentos e alertas, orçamento de R$ 5 com
   alerta em 50%. Fora do gratuito, a cobrança é automática.
3. **Máquina:** Compute Engine › Instâncias de VM › Criar:
   - região **us-east1** (Carolina do Sul), a mais perto do Brasil entre as gratuitas,
     ou us-central1 / us-west1;
   - série **E2**, tipo **e2-micro**, sem *Spot*;
   - disco de inicialização **Ubuntu 24.04 LTS (x86/64)**, tipo **disco permanente
     padrão** (não "balanceado"), 30 GB;
   - Firewall: marque **Permitir tráfego HTTP** e **Permitir tráfego HTTPS**.
4. **IP fixo:** Rede VPC › Endereços IP, promova o IP externo da VM a **estático**. É
   ele que vai no DNS. IP estático solto, sem VM, é cobrado: apague se apagar a VM.
5. **Swap**, porque 1 GB de RAM é pouco para app, banco e Caddy juntos:
   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
   sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```
6. **Docker:** `curl -fsSL https://get.docker.com | sudo sh`.

Cuidado com o tráfego: a saída de dados da VM é cobrada por GB além do que o gratuito
cobre. Para apresentar o projeto não pesa; com o site em uso de verdade (fotos dos
artistas), acompanhe o relatório de faturamento.

## Preparar a VPS (uma vez)

Requisitos: Linux com Docker Engine e o plugin `docker compose`, 2 GB de RAM ou mais,
portas 80 e 443 abertas, e o domínio apontando (registro A) para o IP da VPS.

```bash
# usuário de deploy, sem senha, só com chave
sudo adduser --disabled-password deploy
sudo usermod -aG docker deploy
sudo mkdir -p /opt/feztival/edge && sudo chown -R deploy:deploy /opt/feztival
```

Como `deploy`, em `/opt/feztival`:

1. Copie `deploy/edge/compose.yml` e `deploy/edge/Caddyfile` para `edge/`, crie
   `edge/edge.env` a partir de `edge.env.example` e suba o Caddy:
   `docker compose -f edge/compose.yml up -d`.
2. Crie `production.env` a partir de `env.example`, com a senha do banco, o `APP_URL`,
   o SMTP e o cliente do Google. `chmod 600 production.env`.
3. Se o pacote da imagem no GHCR for privado, autentique o Docker com um token de
   leitura (`read:packages`): `docker login ghcr.io -u <usuario>`. Outra opção é deixar
   o pacote público em GitHub › Packages › feztival › Settings.
4. Backup diário da produção: `crontab -e` e a linha que está no topo de `backup.sh`.

## Preparar o GitHub (uma vez)

Em Settings do repositório:

- **Secrets › Actions:** `VPS_HOST`, `VPS_USER` (`deploy`), `VPS_SSH_KEY` (chave privada
  de um par criado só para isso; a pública vai em `~deploy/.ssh/authorized_keys`) e
  `VPS_KNOWN_HOSTS` (saída de `ssh-keyscan <host>`).
- **Variables › Actions:** `SITE_URL` (domínio de produção) e, quando a VPS estiver
  pronta, `DEPLOY_ENABLED=true`. Sem ela o CI só roda os testes.
- **Environments:** `production`, com a variável `APP_URL`. Se quiser que cada deploy
  espere a aprovação de alguém, marque *Required reviewers*.

## Operação

```bash
cd /opt/feztival
cat production.tag                          # versão no ar
sh deploy.sh production sha-1a2b3c4         # voltar para uma versão anterior
docker compose -p feztival-production logs -f app
```

### Dados de demonstração (para apresentar o projeto)

O seed recusa `NODE_ENV=production`; para rodá-lo de propósito, sobrescreva a variável:

```bash
export STACK=production IMAGE_TAG=$(cat production.tag)
docker compose -p feztival-production --env-file production.env -f compose.yml \
  run --rm -e NODE_ENV=development app node scripts/db.js seed
```

**Antes de abrir o site para gente de verdade, apague esses dados.** O seed cria duas
contas que qualquer pessoa consegue usar, com senha pública no README
(`feztival123`), e oito artistas fictícios. O jeito limpo é recriar o banco: apagar o
volume `feztival-production_pgdata` e rodar o deploy de novo.

### Restaurar um backup da produção

```bash
export STACK=production IMAGE_TAG=$(cat production.tag)
dc() { docker compose -p feztival-production --env-file production.env -f compose.yml "$@"; }
dc stop app
dc exec -T db pg_restore -U feztival -d feztival --clean --if-exists < backups/db-AAAA-MM-DD.dump
docker run --rm -v feztival-production_media:/media -v "$PWD/backups:/backup" \
  alpine:3.22 sh -c 'rm -rf /media/* && tar xzf /backup/media-AAAA-MM-DD.tgz -C /media'
dc start app
```

Teste a restauração de vez em quando, numa máquina de teste: backup que nunca foi restaurado
não é garantia.

## Limites desta configuração

- **Uma réplica por ambiente.** As fotos ficam num volume local e o cache das páginas
  (ISR) fica dentro do container. Para mais de uma réplica, as fotos precisam ir para um
  storage de objetos (trocar `src/lib/mediaStorage.js`) e o cache precisa ser
  compartilhado.
- **Deploy com segundos de indisponibilidade.** O container antigo sai antes do novo
  ficar saudável.
- **Sem homologação.** Toda mudança na `main` vai direto para o ar; os testes do CI são
  a única barreira.
- **1 GB de RAM.** Com swap aguenta a apresentação e pouco acesso; uso real pede uma
  VPS maior.
