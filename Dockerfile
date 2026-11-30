# Imagem de producao do Feztival. Montada pelo GitHub Actions
# (.github/workflows/ci.yml) sem banco: o build nao le o Postgres.
#
#   docker build --build-arg SITE_URL=https://feztival.com.br -t feztival .

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Dominio canonico de producao: as paginas estaticas o gravam no build.
ARG SITE_URL
ENV SITE_URL=$SITE_URL
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    MEDIA_DIR=/data/media
# Saida standalone (server.js + dependencias usadas). scripts/ e db/ entram
# para as migrations: `node scripts/db.js migrate`, usando o pg ja incluido.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/db ./db
# Fotos dos artistas: volume persistente montado aqui (deploy/compose.yml).
RUN mkdir -p /data/media && chown node:node /data/media
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server.js"]
