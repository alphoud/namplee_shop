# Namp'lee — Guide de déploiement Staging & Production (Étape 1.14)

Ce document décrit tout ce qui est déjà prêt dans le dépôt pour l'étape **1.14** (`docs/ARCHITECTURE.md` §16 & §18) et liste exactement les comptes externes à créer et lier le jour où vous déciderez de mettre la boutique en ligne.

---

## 1. Ce qui est déjà prêt dans le dépôt (zéro action technique à refaire)

- **Image Docker de production durcie** : [docker/Dockerfile](../docker/Dockerfile) (`NEXT_STANDALONE=true`, utilisateur non-root `nextjs`, `HEALTHCHECK` sur `/api/health`) + [.dockerignore](../.dockerignore) (interdit l'embarquement de `.env` local — règle `R5`).
- **CI complète sur chaque push/PR** : [.github/workflows/ci.yml](../.github/workflows/ci.yml) (détection de secrets `gitleaks`, `lint`, `typecheck`, `depcruise`, `drizzle-kit check`, tests unitaires + 156 évals IA, migrations + double seed + intégration PostgreSQL 17, build Next.js et build Docker).
- **CD Staging & Production prête à l'emploi** : [.github/workflows/cd.yml](../.github/workflows/cd.yml) :
  - Push sur `main` → migrations automatiques + déploiement **staging** (Cloud Run scale-to-zero) + sonde `/api/health`.
  - Tag `vX.Y.Z` → déploiement **production** protégé par approbation manuelle de l'environnement GitHub `production`.
  - Tant que `GCP_PROJECT_ID` n'est pas renseigné dans GitHub, le workflow CD s'ignore proprement sans échec.
- **Observabilité & alertes proactives (§16.5)** :
  - Logger JSON structuré [src/config/logger.ts](../src/config/logger.ts) (`pino`, rédaction automatique des téléphones/emails/tokens).
  - `/api/health` remonte l'état DB, le nombre de migrations appliquées, `deadOutboxCount` et `lastTickAt`.
  - `POST /api/internal/jobs/tick` exécute l'expiration anti-commandes fantômes, l'outbox, la purge 30 j des chats IA, la réconciliation d'inventaire `T-INV-02` et envoie une alerte email propriétaire dédupliquée (`1 / 12 h`) en cas d'anomalie (`dead` outbox, écart de stock, budget IA ≥ 90 %).
- **Sauvegardes chiffrées quotidiennes & vérification de restauration (§16.6)** : [scripts/backup-encrypted.sh](../scripts/backup-encrypted.sh), [scripts/restore-verify.sh](../scripts/restore-verify.sh) et [.github/workflows/backup-db.yml](../.github/workflows/backup-db.yml).

---

## 2. Faut-il lier le projet à GitHub et à d'autres plateformes ?

**Pour tester en local : NON.** Tout fonctionne déjà à 100 % sur votre machine (Docker PostgreSQL 17, RustFS S3, Mailpit SMTP).

**Pour déployer en ligne (palier MVP gratuit / très low-cost) : OUI**, voici exactement ce qu'il faut relier et dans quel ordre :

| Plateforme | Indispensable au lancement ? | Rôle | Coût démarrage | Lien avec GitHub |
|---|---|---|---|---|
| **GitHub** (dépôt privé) | **Oui** | Code source, CI (`ci.yml`), CD (`cd.yml`), gestion des environnements `staging` / `production` | Gratuit | Source centrale |
| **Neon** (PostgreSQL 17, région EU `eu-central-1`) | **Oui** | Base de données managée (1 branche `staging`, 1 branche `production`) | Gratuit (tier Free) | Copier `DATABASE_URL` (pooler) & `DATABASE_URL_DIRECT` dans GitHub Secrets / Secret Manager |
| **Google Cloud** (Cloud Run + Artifact Registry + Secret Manager + Cloud Scheduler) | **Oui** | Hébergement du conteneur (scale-to-zero), secrets applicatifs et cron `/api/internal/jobs/tick` | Gratuit dans le free tier Cloud Run (carte requise par GCP) | Liaison sécurisée sans clé statique via **Workload Identity Federation** |
| **Cloudflare** (DNS + R2 + Turnstile + Zero Trust Access) | **Oui** | Domaine HTTPS, stockage médias S3 (R2), anti-bot Turnstile, protection `/admin*` (Access) | Gratuit (R2 10 Go/mois, Access ≤ 50 utilisateurs) | Aucun lien GitHub requis — uniquement des variables d'env sur Cloud Run |
| **Resend** | **Oui** | Emails transactionnels (`order.received`, `order.confirmed`, alertes) | Gratuit (3 000 emails/mois) | Aucun lien GitHub requis — `RESEND_API_KEY` dans Secret Manager |
| **Google AI Studio (Gemini Paid Tier)** | **Uniquement si Arame activée** | Modèle `gemini-3.1-flash-lite` (`store: false`) | Paiement à l'usage (très faible) | `GEMINI_API_KEY` dans Secret Manager |
| **Sentry** | Recommandé | Suivi d'erreurs front/back | Gratuit (Developer tier) | `SENTRY_DSN` dans Secret Manager |
| **Wave / PayDunya / Meta WhatsApp Cloud / Yango B2B** | **Non au jour 1** (Phase 4 activable à la carte) | Paiements en ligne, WhatsApp API, courses Yango API | Commissions prestataires | Variables d'env activables sans redéveloppement |

---

## 3. Configuration GitHub Environments (`staging` et `production`)

Dans **GitHub → Settings → Environments**, créez `staging` et `production` (activez *Required reviewers* sur `production`) puis renseignez :

### Variables d'environnement GitHub (`Variables`)
- `GCP_PROJECT_ID` : ID du projet Google Cloud
- `GCP_REGION` : ex. `europe-west1`
- `GCP_WORKLOAD_IDENTITY_PROVIDER` : chemin complet du provider OIDC GitHub
- `GCP_SERVICE_ACCOUNT` : email du service account de déploiement
- `ARTIFACT_REPO` : nom du dépôt Artifact Registry (ex. `namplee`)
- `CLOUD_RUN_SERVICE` : ex. `namplee-staging` / `namplee-prod`
- `ENABLE_DB_BACKUP` : `true` sur `production` une fois R2 et la clé publique `age` configurés

### Secrets GitHub (`Secrets`)
- `DATABASE_URL_DIRECT` : URL directe Neon (utilisée uniquement pour `pnpm run db:migrate` et les backups)
- `PAYLOAD_SECRET` : secret ≥ 32 caractères aléatoires
- *(Pour `backup-db.yml` sur `production`)* : `BACKUP_AGE_PUBLIC_KEY`, `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`

> **Clé de chiffrement `age` :** générez la paire en local (`age-keygen -o namplee-backup-private.key`), gardez la clé privée **hors ligne** chez le propriétaire (coffre-fort de mots de passe), et placez uniquement la clé **publique** (`age1...`) dans `BACKUP_AGE_PUBLIC_KEY`.

---

## 4. Cron Cloud Scheduler & Protection `/admin`

1. **Cron chaque minute (`/api/internal/jobs/tick`)** :
   ```bash
   gcloud scheduler jobs create http namplee-tick-prod \
     --location=europe-west1 \
     --schedule="* * * * *" \
     --uri="https://VOTRE_DOMAINE/api/internal/jobs/tick" \
     --http-method=POST \
     --headers="Authorization=Bearer VOTRE_JOBS_TICK_SECRET"
   ```
2. **Protection `/admin*` (Cloudflare Zero Trust Access)** :
   - Créez une application *Self-hosted* sur `VOTRE_DOMAINE` couvrant le chemin `/admin*` avec politique *Allow* restreinte aux emails nominatifs de la famille (`owner`, `manager`, `atelier`).
3. **Test trimestriel de restauration (§16.6)** :
   - Téléchargez la dernière archive `.dump.age` depuis R2 et exécutez `bash scripts/restore-verify.sh <fichier.dump.age>` contre une branche Neon temporaire.
