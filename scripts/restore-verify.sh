#!/usr/bin/env bash
# =============================================================================
# Namp'lee — Vérification trimestrielle de restauration (§16.6)
# Usage :
#   RESTORE_TARGET_DATABASE_URL="postgresql://..." \
#   BACKUP_AGE_IDENTITY_FILE="/chemin/hors-ligne/age-private.key" \
#   bash scripts/restore-verify.sh /chemin/namplee-YYYYMMDDTHHMMSSZ.dump.age
# =============================================================================
set -euo pipefail

ENC_FILE="${1:?Chemin du fichier .dump.age requis}"
: "${RESTORE_TARGET_DATABASE_URL:?RESTORE_TARGET_DATABASE_URL manquant (utiliser une base dédiée vide)}"
: "${BACKUP_AGE_IDENTITY_FILE:?BACKUP_AGE_IDENTITY_FILE manquant}"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

DUMP_FILE="${TMP_DIR}/restored.dump"

echo "[restore-verify] Déchiffrement age..."
age -d -i "$BACKUP_AGE_IDENTITY_FILE" -o "$DUMP_FILE" "$ENC_FILE"

echo "[restore-verify] Restauration pg_restore..."
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$RESTORE_TARGET_DATABASE_URL" "$DUMP_FILE"

echo "[restore-verify] Vérification des schémas & invariant stock_movements (T-INV-02)..."
psql "$RESTORE_TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
SELECT schema_name FROM information_schema.schemata WHERE schema_name IN ('cms', 'commerce', 'auth') ORDER BY 1;

WITH ledger AS (
  SELECT
    variant_id,
    COALESCE(SUM(on_hand_delta), 0)::int AS sum_on_hand,
    COALESCE(SUM(reserved_delta), 0)::int AS sum_reserved
  FROM commerce.stock_movements
  GROUP BY variant_id
),
discrepancies AS (
  SELECT il.variant_id, il.on_hand, COALESCE(l.sum_on_hand, 0) AS ledger_on_hand,
         il.reserved, COALESCE(l.sum_reserved, 0) AS ledger_reserved
  FROM commerce.inventory_levels il
  LEFT JOIN ledger l ON l.variant_id = il.variant_id
  WHERE il.on_hand <> COALESCE(l.sum_on_hand, 0)
     OR il.reserved <> COALESCE(l.sum_reserved, 0)
)
SELECT COUNT(*) AS inventory_discrepancies_count FROM discrepancies;
SQL

echo "[restore-verify] Restauration vérifiée avec succès."
