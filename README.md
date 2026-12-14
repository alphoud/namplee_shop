# Namp'lee — Plateforme E-Commerce Artisanale

Plateforme e-commerce complète, modulaire et portable pour **Namp'lee** (*« petite fille »* en langue sénégalaise), marque familiale dakaroise de cosmétiques artisanaux à base de beurre de karité fouetté et d'huiles végétales.

- **Source de vérité architecture :** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) (v1.4.0)
- **Spécification & bilan Phase 1 (MVP) :** [docs/PHASE1_MVP_SPEC_ET_BILAN.md](./docs/PHASE1_MVP_SPEC_ET_BILAN.md)
- **Spécification Phase 2 (Comptes clientes & Fidélisation) :** [docs/PHASE2_COMPTES_SPEC.md](./docs/PHASE2_COMPTES_SPEC.md)
- **Spécification Phase 3 (Assistant IA « Arame ») :** [docs/PHASE3_ASSISTANT_IA_SPEC.md](./docs/PHASE3_ASSISTANT_IA_SPEC.md)
- **Spécification Phase 4 (Paiements API, WhatsApp Cloud, Yango & Wolof) :** [docs/PHASE4_EXTENSIONS_SPEC.md](./docs/PHASE4_EXTENSIONS_SPEC.md)
- **Spécification Phase 5 (Formalisation OHADA & Croissance) :** [docs/PHASE5_FORMALISATION_CROISSANCE_SPEC.md](./docs/PHASE5_FORMALISATION_CROISSANCE_SPEC.md)
- **Guide de déploiement Staging & Production (Étape 1.14) :** [docs/DEPLOIEMENT_ETAPE_1_14.md](./docs/DEPLOIEMENT_ETAPE_1_14.md)
- **Plan d'action « Vie réelle » (équipe Namp'lee) :** [docs/PLAN_VIE_REELLE.md](./docs/PLAN_VIE_REELLE.md)

---

## Architecture en un coup d'œil

Monolithe modulaire TypeScript (**Next.js 15 App Router + Payload CMS 3 + Drizzle ORM sur PostgreSQL 17**) suivant une architecture hexagonale stricte vérifiée par `dependency-cruiser` :

- **Schémas PostgreSQL séparés (aucune FK inter-schémas)** :
  - `cms` : Payload CMS 3 (catalogue, ingrédients, zones de livraison, livreurs, pages légales, `business_profile`, `shop_settings`, comptes admins RBAC).
  - `commerce` : cœur transactionnel Drizzle (stock ACID avec journal append-only `stock_movements`, paniers, commandes acheteur/destinataire/payeur, confirmation anti-fantômes, encaissements manuels, documents commerciaux OHADA, profils clientes, carnet `saved_recipients`, `consent_records`, `outbox_events`, `audit_log`).
  - `auth` : Better Auth pour les comptes clientes (Phase 2).
- **Frontières hexagonales (`src/modules/`)** : `shared`, `catalog`, `inventory`, `fulfillment`, `cart`, `orders`, `legal`, `notifications`, `payments`, `accounts` (Phase 2), `assistant` (Phase 3 — « Arame » sur `gemini-3.1-flash-lite` + validateur déterministe 7 règles), `promotions` et `reviews` (Phase 5). Aucune importation Next.js, Payload, Drizzle, `@google/genai`, SDK tiers ou `process.env` dans `domain/`, `application/` ou `ports/`.
- **Adaptateurs interchangeables (`src/adapters/`)** : CMS Payload (dont le journal éditorial SEO `/journal`), Drizzle/PostgreSQL, S3 (RustFS en local / Cloudflare R2 en prod), Better Auth, Email (Console / SMTP Mailpit / Resend), WhatsApp (click-to-chat & Meta WhatsApp Cloud API), Rate Limiter (Memory / Postgres), Cloudflare Turnstile & CDN purger, LLM (Gemini 3.1 Flash-Lite & adaptateur local déterministe hors ligne), Paiements (Manuel, Wave Checkout, PayDunya) & Livraisons (Manuel interne/Yango & Yango Delivery B2B API), i18n Français + Wolof (`src/i18n/wo.json` sous `WOLOF_ENABLED`).
- **Double interface d'administration** :
  - `/admin` : Payload CMS 3 (catalogue, ingrédients, journal éditorial SEO, zones, médias, pages légales, réglages).
  - `/admin/atelier` : Back-office opérationnel mobile-first conçu pour la famille (écran Aujourd'hui, commandes, création rapide téléphone/WhatsApp, stock/fabrications, caisse livreurs, bons de livraison, documents commerciaux OHADA, tableau de bord des ventes + export CSV, promotions et modération des avis).

---

## Prérequis locaux

- **Node.js ≥ 22** et **pnpm 10** (`corepack enable`)
- **Docker Desktop** (ou compatible Docker Compose) pour PostgreSQL 17, RustFS (S3 local) et Mailpit (SMTP local)
- **Google Chrome** installé localement pour exécuter la suite E2E Playwright (optionnel pour le dev courant)

---

## Démarrage rapide (développement local)

1. **Configurer l'environnement**
   ```bash
   cp .env.example .env
   ```
   Les valeurs par défaut de `.env.example` pointent vers les services locaux du `docker/compose.yaml`.

2. **Démarrer les services Docker (PostgreSQL 17 sur `:5433`, RustFS S3 sur `:9000/:9001`, Mailpit sur `:1025/:8025`)**
   ```bash
   docker compose -f docker/compose.yaml up -d
   ```

3. **Installer les dépendances**
   ```bash
   pnpm install
   ```

4. **Appliquer les migrations (CMS + Commerce/Auth + triggers append-only) et charger les données initiales**
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```

5. **Lancer le serveur de développement**
   ```bash
   pnpm dev
   ```

### URLs locales principales

| Service / Interface | URL locale |
|---|---|
| Boutique (Storefront) | `http://localhost:3000` |
| Back-office opérationnel « Atelier » | `http://localhost:3000/admin/atelier` |
| CMS Payload (Catalogue, Zones, Légal) | `http://localhost:3000/admin` |
| Espace client (Phase 2) | `http://localhost:3000/compte` |
| Santé / migrations | `http://localhost:3000/api/health` |
| Mailpit (boîte emails locaux) | `http://localhost:8025` |
| RustFS Console (S3 local) | `http://localhost:9001` |

---

## Commandes utiles

| Script | Rôle |
|---|---|
| `pnpm dev` | Serveur de développement Next.js |
| `pnpm build` | Build de production (standalone) |
| `pnpm lint` | ESLint (`src`, `scripts`, `seeds`, `tests`) |
| `pnpm typecheck` | Vérification TypeScript strict (`tsc --noEmit`) |
| `pnpm depcruise` | Vérification des frontières hexagonales (`.dependency-cruiser.cjs`) |
| `pnpm db:check:commerce` | Vérification de dérive des migrations Drizzle (`drizzle-kit check`) |
| `pnpm db:migrate` | Exécution ordonnée des migrations Payload puis Drizzle |
| `pnpm db:seed` | Chargement idempotent du catalogue initial, zones, pages légales et réglages |
| `pnpm payload:importmap` | Régénération de `src/app/(payload)/admin/importMap.js` |
| `pnpm test:unit` | Tests unitaires & property-based (`vitest --project unit`) |
| `pnpm test:integration` | Tests d'intégration sur PostgreSQL 17 & Mailpit réels (`vitest --project integration`) |
| `pnpm test:e2e` | Suite E2E Playwright (mobile & desktop) |

---

## Avancement par phase

- [x] **Phase 1 — MVP (Prise de commande, opérations « Atelier », stock ACID, légal, storefront)** : **Terminée et vérifiée de bout en bout** (`E2E-01..04`, intégration PG, voir [docs/PHASE1_MVP_SPEC_ET_BILAN.md](./docs/PHASE1_MVP_SPEC_ET_BILAN.md)).
- [x] **Phase 2 — Comptes clientes & Fidélisation (Better Auth)** : **Terminée et vérifiée de bout en bout** (unitaires, intégration PG `customer-accounts-phase2`, Playwright `E2E-05`, voir [docs/PHASE2_COMPTES_SPEC.md](./docs/PHASE2_COMPTES_SPEC.md)).
- [x] **Phase 3 — Assistant IA (« Arame » sur Gemini 3.1 Flash-Lite)** : **Terminée et vérifiée de bout en bout** (unitaires + 156 évals IA conformes §11.9, intégration PG `assistant-phase3`, Playwright `E2E-06`, voir [docs/PHASE3_ASSISTANT_IA_SPEC.md](./docs/PHASE3_ASSISTANT_IA_SPEC.md)).
- [x] **Phase 4 — Paiements API (Wave, PayDunya), WhatsApp Cloud API, Yango API, Wolof** : **Terminée et vérifiée de bout en bout** (unitaires, intégration PG `phase4-payments-and-webhooks`, voir [docs/PHASE4_EXTENSIONS_SPEC.md](./docs/PHASE4_EXTENSIONS_SPEC.md)).
- [x] **Phase 5 — Formalisation NINEA/Factures/Avoirs & Croissance (Promotions, Avis vérifiés, Journal SEO, Ventes & CSV OHADA)** : **Terminée et vérifiée de bout en bout** (unitaires, intégration PG `phase5-formalization-and-growth`, Playwright `E2E-07`, build prod ≤ 124 Ko JS, voir [docs/PHASE5_FORMALISATION_CROISSANCE_SPEC.md](./docs/PHASE5_FORMALISATION_CROISSANCE_SPEC.md)).
- [ ] **Étape 1.14 — Déploiement cloud staging & production** : en attente des comptes cloud & démarches hors code ([docs/PLAN_VIE_REELLE.md](./docs/PLAN_VIE_REELLE.md)).
