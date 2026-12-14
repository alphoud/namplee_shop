# Namp'lee — Spécification réalisée et bilan de la Phase 1 (MVP)

| Champ | Valeur |
|---|---|
| Version | 1.0.0 |
| Date | 2026-12-09 |
| Statut | **Implémentée et 100 % vérifiée** (étapes 1.1 à 1.13 de `docs/ARCHITECTURE.md` §17) |
| Référence architecture | [docs/ARCHITECTURE.md](./ARCHITECTURE.md) (v1.2.0) |

---

## 1. Résumé exécutif

La Phase 1 couvre l'intégralité du périmètre opérationnel MVP de Namp'lee :
1. **Socle technique hexagonal et migrations versionnées** (Payload CMS 3 schéma `cms`, Drizzle ORM schémas `commerce` et `auth`, triggers PostgreSQL append-only, Docker Compose local PostgreSQL 17 + RustFS S3 + Mailpit).
2. **Catalogue, stock ACID et zones de livraison Dakar–Thiès** (réservations atomiques sans overselling, journal `stock_movements` immuable, lots de fabrication, alertes retour en stock).
3. **Tunnel de commande pour soi & diaspora (« Commander pour un proche »)** avec tarification 100 % serveur (`quoteHash`), idempotence UUID, anti-bot Turnstile, limitation de débit, réputation téléphonique, confirmation anti-commandes fantômes (`GET` lecture seule, `POST` confirmation unique, expiration automatique via outbox/tick).
4. **Boutique publique (Storefront)** conforme à la direction artistique Namp'lee (tokens karité/lin/aubergine/fil d'or, logo SVG ajouré `<mask>`, polices auto-hébergées Fraunces & Albert Sans, i18n `next-intl` avec touches de wolof urbain `<span lang="wo">`, pages légales dynamiques, SEO JSON-LD/sitemap/robots, Service Worker + `/offline`).
5. **Back-office opérationnel mobile-first « Atelier »** (`/admin/atelier`) : tableau « Aujourd'hui », gestion des commandes & appels destinataires, création rapide téléphone/WhatsApp, gestion du stock & lots de fabrication, caisse livreurs, bons de livraison (`hide_prices_on_slip` respecté) et reçus de commande (`REC-...`, factures bloquées sans NINEA).

> L'étape 1.14 (déploiement staging/production sur Cloud Run + Neon + R2 + Cloudflare) dépend des comptes cloud et démarches « Vie réelle » suivies dans [docs/PLAN_VIE_REELLE.md](./PLAN_VIE_REELLE.md).

---

## 2. Architecture implémentée

### 2.1 Modules métier (`src/modules/` — 0 violation `dependency-cruiser`)
- `src/modules/shared/` : `Money` (entiers XOF), `PhoneNumber` (E.164 + validation `+221`), `Result<T, DomainError>`, `DomainError` + catalogue complet de codes HTTP, `Clock`, `IdGenerator` (UUIDv7), `UnitOfWork`, ports `MediaStorage`, `RateLimiter`, `BotVerifier`, `CdnPurger`.
- `src/modules/catalog/` : port `CatalogReader`, tri merchandising déterministe (`BR-STK-02` : disponibles → stock bas → épuisés, puis `merch_position`, puis `createdAt`), règles de publication (`BR-CAT-02`, `BR-CAT-04`).
- `src/modules/inventory/` : `InventoryService` & `InventoryRepository` — `recordProduction`, `reserve`, `release`, `dispatch`, `restockReturn`, `adjustInventory`, `recordLoss`, `reconcile`. Ordre de verrouillage trié par `variantId` pour éliminer les deadlocks ; chaque mouvement écrit dans `commerce.stock_movements` dans la même transaction SQL.
- `src/modules/fulfillment/` : `ShippingConfigReader`, `DeliveryProvider`, validation de zone active (`BR-LIV-01`, `BR-LIV-02`).
- `src/modules/cart/` : `CartPricingService` (calcul pur serveur + seuil de livraison offerte + `quoteHash` SHA-256), `CartService` (paniers invités via cookie `HttpOnly` `namplee_cart`, aucun blocage de stock au panier).
- `src/modules/orders/` : machine à états complète (`§7.1`), `PlaceOrderService` (vérification `quoteHash` 409 `PRICE_CHANGED`, idempotence 422 `IDEMPOTENCY_KEY_REUSED`, plafond `TOO_MANY_PENDING_ORDERS`, réputation `require_prepayment`/`blocked`, réservation atomique, création `outbox_events` + `consent_records`), `OrderConfirmationService` (confirmation lien/code/WhatsApp/admin, expiration automatique `unconfirmed_timeout`), `OrderOperationsService` (préparation, contact destinataire, expédition livreur interne ou Yango manuel, encaissements manuels, remise caisse livreur, annulation, retour).
- `src/modules/legal/` : `CommercialDocumentService` (génération de reçus `REC-YYYY-NNNNN`, interdiction technique de `invoice` sans `ninea` + contrainte SQL `commercial_docs_invoice_ninea_chk`, mentions légales dynamiques depuis `business_profile`).
- `src/modules/notifications/` : `OutboxProcessor` (`FOR UPDATE SKIP LOCKED`, backoff exponentiel, passage en `dead` après épuisement des tentatives), rendu de templates (`Annexe D`), port `NotificationChannel`.
- `src/modules/payments/` : port `PaymentProvider` (implémentation `ManualPaymentProvider` pour le MVP).

### 2.2 Adaptateurs (`src/adapters/`)
- `cms/payload/` : 13 collections (`admins`, `media`, `ingredients`, `categories`, `products`, `product_variants`, `delivery_zones`, `couriers`, `delivery_providers`, `legal_documents`, `faq_items`, `banners`, `redirects`), 2 globals (`business_profile`, `shop_settings`), i18n admin français, bannière d'accès rapide `AtelierBanner` vers `/admin/atelier`.
- `db/drizzle/` : schémas `auth`, `commerce` (`schema/auth.ts`, `schema/commerce-orders.ts`, `schema/commerce-ops.ts`), repositories (`inventory`, `cart`, `order`, `outbox`), `DrizzleUnitOfWork`.
- `storage/s3/` : adaptateur S3 générique (RustFS local / Cloudflare R2 prod).
- `notifications/` : `console`, `email-smtp` (Nodemailer / Mailpit), `email-resend`, `whatsapp-click-to-chat`.
- `ratelimit/` : `memory`, `postgres`.
- `bot/turnstile/`, `cdn/cloudflare/`, `payments/manual/`, `delivery/manual/`.

### 2.3 Migrations SQL et contraintes actives
- `migrations/cms/20261208_161321_initial_cms.ts` : schéma `cms` complet (Payload 3, `idType: 'uuid'`).
- `migrations/commerce/0000_initial_commerce_auth.sql` : schémas `commerce` et `auth` complets (toutes les contraintes `CHECK` de stock, états de commande, téléphone `+221`, formules de totaux, NINEA facture, index partiels).
- `migrations/commerce/0001_append_only_guards.sql` : triggers PostgreSQL interdisant `UPDATE`/`DELETE` sur `stock_movements`, `order_events`, `consent_records` et `audit_log`.

---

## 3. Contrats d'API livrés en Phase 1

### 3.1 API publique & storefront (`src/app/api/`)
| Endpoint | Méthode | Rôle & garanties |
|---|---|---|
| `/api/health` | `GET` | Vérification de connectivité PostgreSQL et état du service. |
| `/api/availability` | `GET` | Îlot dynamique de disponibilité par `variantIds` (`Cache-Control: no-store`). |
| `/api/cart` | `GET` | Devis panier serveur (montants XOF, seuil gratuit, `quoteHash`) pour un `zoneId` optionnel. |
| `/api/cart/items` | `POST` | Ajout/mise à jour/suppression d'une ligne (contrôle CSRF `Origin`, aucune réservation de stock). |
| `/api/orders` | `POST` | Soumission de commande atomique (Turnstile, rate limit, `idempotencyKey`, `quoteHash`, réservation stock, pose du cookie signé HMAC `namplee_order_receipt`). |
| `/api/orders/confirm/[orderNumber]` | `GET` / `POST` | `GET` : lecture seule du statut ; `POST` : confirmation par jeton ou code (idempotent/usage unique). |
| `/api/orders/track` | `POST` | Suivi public par `orderNumber` + téléphone acheteur/destinataire (sans exposition d'adresse complète). |
| `/api/back-in-stock` | `POST` | Inscription « Me prévenir du retour » avec consentement explicite horodaté. |
| `/api/internal/jobs/tick` | `POST` | Exécution protégée par `X-Jobs-Secret` (expiration des commandes non confirmées + dépilement `outbox_events`). |

### 3.2 API Back-office « Atelier » (`src/app/api/admin/`)
Toutes les routes exigent une session admin Payload valide (`requireAdminSession`), vérifient le rôle RBAC (`owner`, `manager`, `atelier`, `livraison`) et l'origine CSRF sur les mutations, et journalisent dans `commerce.audit_log` :
- `GET /api/admin/dashboard` : synthèse opérationnelle « Aujourd'hui ».
- `GET / POST /api/admin/orders` : liste filtrable et création de commande prise par téléphone/WhatsApp (`admin_created`).
- `GET /api/admin/orders/[id]` et `POST /api/admin/orders/[id]/actions` : actions métier (`confirm_buyer`, `confirm_recipient`, `log_contact_attempt`, `transition`, `assign_shipment`, `record_payment`, `cancel`, `return`, `issue_document`).
- `GET /api/admin/inventory` et `POST /api/admin/inventory/actions` : niveaux de stock, `production`, `adjustment`, `loss`, `reconcile`.
- `GET /api/admin/cash` et `POST /api/admin/cash/remit` : suivi et remise de caisse livreurs.
- `GET / POST /api/admin/privacy/customer` (`owner` uniquement) : export JSON et anonymisation manuelle CDP/RGPD.

---

## 4. Inventaire des écrans livrés

### 4.1 Storefront (`src/app/(storefront)/`)
- `/` (Accueil éditorial, hero, catalogue mis en avant, histoire & réassurance Teranga)
- `/boutique` (Catalogue trié selon `BR-STK-02`, épuisés déclassés en fin de liste)
- `/produits/[slug]` (Fiche produit enrichie, composition INCI, bienfaits approuvés, badge « bio » conditionné au certificat, îlot stock/ajout panier, formulaire retour en stock, JSON-LD `Product`/`Offer`)
- `/panier`, `/commande` (séparation acheteur / destinataire `+221`, mode cadeau/surprise/masquer prix, zones actives uniquement)
- `/commande/merci/[orderNumber]` (protégée par cookie HMAC-SHA256 `namplee_order_receipt` anti-IDOR, bouton WhatsApp click-to-chat et lien de confirmation)
- `/c/[orderNumber]` (page de confirmation `GET` neutre + bouton `POST` « Waaw, je confirme »)
- `/suivi`, `/notre-histoire`, `/faq`, `/livraison-retours`, `/mentions-legales`, `/cgv`, `/confidentialite`, `/offline` + `public/sw.js`, `sitemap.ts`, `robots.ts`

### 4.2 Back-office « Atelier » (`src/app/(atelier)/admin/atelier/`)
- `/admin/atelier` (Vue « Aujourd'hui »)
- `/admin/atelier/commandes`, `/admin/atelier/commandes/nouvelle`, `/admin/atelier/commandes/[id]`, `/admin/atelier/commandes/[id]/bon-livraison` (`BR-CMD-03` masque les prix si demandé)
- `/admin/atelier/stock` (Fabrication, inventaire, pertes, historique)
- `/admin/atelier/caisse` (Encaissements livreurs & remises)

---

## 5. Matrice de traçabilité des vérifications (Phase 1)

| Vérification / ID | Fichier / Commande | Résultat vérifié |
|---|---|---|
| Lint ESLint | `eslint src scripts seeds tests playwright.config.ts` | **0 erreur** |
| TypeScript strict | `tsc --noEmit` | **0 erreur** |
| Frontières hexagonales | `dependency-cruise src --config .dependency-cruiser.cjs` | **0 violation** (184 modules, 534 dépendances) |
| Dérive schéma DB | `drizzle-kit check` | **0 dérive** |
| `T-PRC-01`, `T-INV-04`, `T-ORD-06`, `T-ORD-07`, `T-CHK-02`, Money/Phone/Catalog/Outbox | `vitest run --project unit` (8 fichiers) | **33/33 passés** |
| `T-INV-01` (50 réservations // sur stock 10), `T-INV-02`, `T-INV-03`, `T-INV-04` | `tests/integration/inventory-concurrency.test.ts` & `db-constraints.test.ts` | **Passés** (PostgreSQL 17 réel) |
| `T-PRC-02`, `T-ORD-01..05`, `T-ORD-07`, `T-CHK-01`, outbox SMTP Mailpit + dead-letter | `tests/integration/orders-lifecycle-and-outbox.test.ts` | **Passés** |
| `T-LEG-01`, `T-SEC-01`, catalogue/panier, privacy admin | `tests/integration/admin-api-and-legal.test.ts` & `catalog-cart-access.test.ts` | **Passés** (total intégration : **21/21**) |
| Build production & budget JS | `next build` | **Réussi** (First Load JS partagé 101 Ko ; `/produits/[slug]` 122 Ko < 170 Ko) |
| `E2E-01` + `T-CNF-01`, `E2E-02`, `E2E-03`, `E2E-04` | `tests/e2e/phase1-mvp.spec.ts` (Playwright) | **4/4 passés** |

---

## 6. Décisions techniques stabilisées (ADR-020)

Les arbitrages d'implémentation stabilisés pendant la Phase 1 sont formalisés dans `ADR-020` de [docs/ARCHITECTURE.md](./ARCHITECTURE.md) :
1. **RustFS** retenu comme serveur S3 local dans `docker/compose.yaml` (léger, compatible API S3 AWS SDK v3, remplaçant MinIO en local).
2. **Groupe de routes `(atelier)`** séparé sous `/admin/atelier` (layout racine dédié évitant tout conflit CSS/HTML avec Payload sous `/admin`).
3. **Polices auto-hébergées `@fontsource-variable/fraunces` et `@fontsource-variable/albert-sans`** (build 100 % reproductible hors ligne, variables `--font-display`/`--font-text` prêtes pour bascule *Reckless Neue* / *Haffer*).
4. **Cookie signé HMAC-SHA256 `namplee_order_receipt`** (`HttpOnly`, `SameSite=Lax`, 24 h) pour sécuriser l'accès à `/commande/merci/[orderNumber]` sans exposer les coordonnées par simple énumération du numéro de commande.
