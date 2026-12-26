# Build de producao do Feztival, para rodar em qualquer maquina com Docker.
# Uso: compose.yaml. O build nao le o banco.
FROM node:24-alpine
WORKDIR /app
# Pastas criadas como node: o app grava as fotos (volume) e o cache de paginas.
RUN mkdir -p /data/media && chown -R node:node /app /data
USER node
ENV NEXT_TELEMETRY_DISABLED=1

# Antes do codigo: so reinstala as dependencias quando o package-lock muda.
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci

COPY --chown=node:node . .
RUN npm run build

ENV NODE_ENV=production MEDIA_DIR=/data/media
EXPOSE 3000
# Aplica as migrations pendentes e so entao sobe o site.
CMD ["sh", "-c", "node scripts/db.js migrate && exec node node_modules/next/dist/bin/next start"]
