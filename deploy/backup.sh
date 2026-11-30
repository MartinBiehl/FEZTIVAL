#!/bin/sh
# Backup diario da PRODUCAO: banco (pg_dump) e fotos dos artistas. Pelo cron
# da VPS (crontab -e):
#   15 3 * * * sh /opt/feztival/backup.sh >> /opt/feztival/backups/backup.log 2>&1
#
# Guarda 14 dias em /opt/feztival/backups. Backup que so existe na VPS morre
# junto com ela: copie a pasta para fora (rclone para um bucket, por exemplo).
# Restauracao: deploy/README.md.
set -eu

cd "$(dirname "$0")"
export STACK=production
IMAGE_TAG=$(cat production.tag)
export IMAGE_TAG
STAMP=$(date +%Y-%m-%d)
mkdir -p backups

docker compose -p feztival-production --env-file production.env -f compose.yml \
  exec -T db pg_dump -U feztival -Fc feztival > "backups/db-$STAMP.dump"
docker run --rm -v feztival-production_media:/media:ro -v "$PWD/backups:/backup" \
  alpine:3.22 tar czf "/backup/media-$STAMP.tgz" -C /media .

find backups -name 'db-*.dump' -mtime +14 -delete
find backups -name 'media-*.tgz' -mtime +14 -delete
echo "$STAMP: backup ok."
