#!/usr/bin/env bash
# =============================================================================
# Namp'lee — Sauvegarde quotidienne chiffrée PostgreSQL → S3/R2 (§16.6)
# Prérequis : pg_dump, age, aws (CLI v2)
# Variables requises :
#   DATABASE_URL_DIRECT, BACKUP_AGE_PUBLIC_KEY, S3_ENDPOINT, S3_BUCKET,
#   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY
# =============================================================================
set -euo pipefail

: "${DATABASE_URL_DIRECT:?DATABASE_URL_DIRECT manquant}"
: "${BACKUP_AGE_PUBLIC_KEY:?BACKUP_AGE_PUBLIC_KEY manquant}"
: "${S3_ENDPOINT:?S3_ENDPOINT manquant}"
: "${S3_BUCKET:?S3_BUCKET manquant}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

DUMP_FILE="${TMP_DIR}/namplee-${STAMP}.dump"
ENC_FILE="${DUMP_FILE}.age"
REMOTE_KEY="backups/postgres/namplee-${STAMP}.dump.age"

echo "[backup] Dump PostgreSQL (custom format, sans propriétaire)..."
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL_DIRECT" --file="$DUMP_FILE"

echo "[backup] Chiffrement asymétrique age..."
age -r "$BACKUP_AGE_PUBLIC_KEY" -o "$ENC_FILE" "$DUMP_FILE"
rm -f "$DUMP_FILE"

echo "[backup] Envoi vers s3://${S3_BUCKET}/${REMOTE_KEY}..."
aws s3 cp "$ENC_FILE" "s3://${S3_BUCKET}/${REMOTE_KEY}" \
  --endpoint-url "$S3_ENDPOINT" \
  --no-progress

echo "[backup] Terminé avec succès : ${REMOTE_KEY}"
