#!/bin/sh
# Sobe uma versao num ambiente da VPS. Chamado pelo GitHub Actions via SSH:
#   sh /opt/feztival/deploy.sh staging sha-1a2b3c4
#
# Ordem: baixa a imagem, aplica as migrations, troca o container e espera o
# health check (/api/health). Se a versao nova nao ficar saudavel, volta para
# a anterior. Por isso migration precisa ser compativel com a versao anterior
# do app (adicionar coluna, sim; renomear ou apagar, so num deploy seguinte).
set -eu

USAGE='uso: deploy.sh <staging|production> <tag-da-imagem>'
STACK=${1:?$USAGE}
IMAGE_TAG=${2:?$USAGE}
case "$STACK" in
  staging | production) ;;
  *) echo "ambiente invalido: $STACK. $USAGE" >&2; exit 1 ;;
esac

cd "$(dirname "$0")"
export STACK IMAGE_TAG
compose() {
  docker compose -p "feztival-$STACK" --env-file "$STACK.env" -f compose.yml "$@"
}

PREVIOUS_TAG=$(cat "$STACK.tag" 2>/dev/null || true)

compose pull app
compose up -d --wait db
compose run --rm --no-deps app node scripts/db.js migrate

if compose up -d --wait --wait-timeout 120 app; then
  echo "$IMAGE_TAG" > "$STACK.tag"
  docker image prune -f > /dev/null
  echo "$STACK: $IMAGE_TAG no ar."
else
  echo "$STACK: $IMAGE_TAG nao ficou saudavel." >&2
  compose logs --tail 50 app >&2
  if [ -n "$PREVIOUS_TAG" ]; then
    IMAGE_TAG=$PREVIOUS_TAG compose up -d --wait app
    echo "$STACK: voltou para $PREVIOUS_TAG." >&2
  fi
  exit 1
fi
