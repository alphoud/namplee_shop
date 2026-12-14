# Namp'lee — Document d'ingénierie et d'architecture (source de vérité)

| Champ | Valeur |
|---|---|
| Version | 1.4.0 |
| Statut | **Validé** — Phases 1, 2, 3, 4 et 5 terminées et vérifiées de bout en bout (statique, unitaires, 156 évals IA, intégration PG 17 & E2E Playwright `E2E-01..07`) ; seule l'étape 1.14 (mise en ligne cloud) reste en attente du volet « Vie réelle » (`§18.1`) |
| Date | 2026-12-14 |
| Périmètre | Plateforme e-commerce Namp'lee : boutique, back-office, assistant IA, extensions (paiements, WhatsApp, wolof) |
| Remplace | RFC-001 (conversation de cadrage) |

---

## 0. Mode d'emploi (lire en premier — en particulier pour les agents d'implémentation)

1. Ce document est la **source de vérité unique**. En cas de conflit entre ce document et une intuition, une habitude ou un exemple de framework, **ce document gagne**.
2. Les mots **DOIT / NE DOIT PAS / DEVRAIT / PEUT** ont le sens de la RFC 2119.
3. Toute dérogation à une décision DOIT faire l'objet d'une nouvelle entrée dans le journal des décisions (§20), validée par le propriétaire du projet, **avant** d'être implémentée.
4. Les éléments marqués **[À CONFIRMER]** sont des valeurs métier inconnues à ce jour (voir §19). Un agent NE DOIT PAS inventer de valeur pour ces champs : il utilise `NULL` / désactive la fonctionnalité concernée et le signale.
5. L'implémentation suit la roadmap (§17) **dans l'ordre**. Une étape = une Pull Request = des critères d'acceptation vérifiés.
6. Règles absolues (non négociables) :
   - **R1** — Aucun prix, total, frais ou stock n'est jamais calculé ni écrit par un LLM ni par le client (navigateur). Seul le serveur calcule (§8).
   - **R2** — Toute écriture de stock passe par le module `inventory` et produit une ligne de journal `stock_movements` dans la même transaction (§6.3).
   - **R3** — Aucun code de domaine (`src/modules/**/domain`, `src/modules/**/application`) n'importe Next.js, Payload, Drizzle, un SDK fournisseur ou `process.env` (§4).
   - **R4** — Montants en **entiers XOF** (pas de décimales, pas de `float`).
   - **R5** — Aucun secret dans le dépôt. Variables d'environnement validées au démarrage (§12, Annexe A).
   - **R6** — Aucun effet de bord externe (email, WhatsApp, HTTP, LLM) à l'intérieur d'une transaction SQL : utiliser l'outbox (§4.6).
   - **R7** — Livraison uniquement dans les zones actives (Dakar → Thiès). Aucune expédition internationale.

---

## 1. Contexte, périmètre et glossaire

### 1.1 Marque
- **Namp'lee** (« petite fille » en langue sénégalaise) : marque familiale de cosmétiques artisanaux à base de karité fouetté (« chantilly de karité »), fabriqués à la main à Dakar par une mère et sa famille.
- Nom affiché : **Namp'lee**. Identifiant technique (slugs, domaine, préfixes) : **namplee**. Monogramme : **lee**.
- Clientèle : Dakar et environs (jusqu'à Thiès) + **diaspora** qui commande pour un proche au Sénégal.
- Canaux actuels : flyers + WhatsApp (+221 76 021 00 00, +221 78 192 71 71).

### 1.2 Périmètre MVP (Phase 1)
Prise de commande en ligne (pour soi ou pour un proche), confirmation obligatoire, réception et gestion des commandes côté admin, préparation, livraison (livreurs internes ou Yango en mode manuel), encaissement manuel (paiement à la livraison ou arrangement direct), gestion du catalogue et du stock par des non-techniciens.

### 1.3 Hors périmètre (explicitement)
Expédition hors zones Dakar–Thiès ; expédition internationale ; marketplace multi-vendeurs ; abonnements ; application mobile native.

### 1.4 Glossaire
| Terme | Définition |
|---|---|
| Acheteur (buyer) | Personne qui passe la commande (peut résider à l'étranger). |
| Destinataire (recipient) | Personne qui reçoit la commande à Dakar/Thiès. Peut être l'acheteur. |
| Payeur (payer) | `buyer` ou `recipient` : qui règle la commande. |
| Variante | Unité vendable (SKU) : un produit dans un format donné (ex. pot 250 g). |
| Disponible | `on_hand − reserved` pour une variante. |
| Réservation | Stock bloqué par une commande non encore expédiée. |
| Confirmation | Validation explicite de l'acheteur (et joignabilité du destinataire) avant expédition. |
| Zone | Zone de livraison (communes, frais, délai). |
| Outbox | Table d'événements écrits dans la transaction métier, traités ensuite par un job. |
| Port / Adaptateur | Interface métier / implémentation technique interchangeable. |

---

## 2. Règles métier (référence)

### 2.1 Catalogue
- **BR-CAT-01** Un produit a ≥ 1 variante. Le prix est porté par la variante (`price_xof`, entier > 0).
- **BR-CAT-02** Un produit ne peut passer en `active` (publié) que si la **checklist de publication** est satisfaite (§9.6).
- **BR-CAT-03** Un produit/variante n'est jamais supprimé physiquement : `archived`.
- **BR-CAT-04** La mention « bio » n'est affichée que pour un ingrédient `organic_certified = true` avec certificat téléversé. Sinon le système affiche « pur » / « naturel ».
- **BR-CAT-05** Les bienfaits affichés sont des **allégations approuvées** saisies par l'admin (champ `benefits`) ; aucun texte de bienfait n'est généré automatiquement.

### 2.2 Stock
- **BR-STK-01** Un produit à stock 0 reste visible et indexé, avec l'état « Épuisé » et le formulaire « Me prévenir du retour ».
- **BR-STK-02** Tri des listes : (1) disponibles, (2) stock bas, (3) épuisés ; puis `merch_position` croissant, puis date de création décroissante. Un produit épuisé n'est **jamais** en tête.
- **BR-STK-03** « Plus que N » n'est affiché que si `0 < disponible ≤ seuil_stock_bas` et N est **réel** (aucune fausse rareté).
- **BR-STK-04** Le stock est réservé à la soumission de la commande, libéré à l'annulation/expiration, décompté physiquement au départ en livraison (`out_for_delivery`).
- **BR-STK-05** Une correction d'inventaire exige un motif et ne peut descendre sous la quantité réservée.

### 2.3 Zones de livraison
- **BR-LIV-01** Zones servies : Dakar et environs jusqu'à Thiès. Le destinataire DOIT choisir une commune dans une liste fermée issue des zones actives. Commune absente → message « Contactez-nous sur WhatsApp » (pas de commande).
- **BR-LIV-02** Une zone ne peut être `active` que si `fee_xof` et le délai sont renseignés.
- **BR-LIV-03** Frais : `fee_xof` de la zone, offerts si `free_shipping_threshold_xof` non nul et `sous-total − remise ≥ seuil`.
- **BR-LIV-04** Valeurs initiales : voir Annexe C (Dakar ville connue : 1 000 F, offerte dès 10 000 F, 24–48 h ; autres zones **[À CONFIRMER]**).
- **BR-LIV-05** Modes : livreur interne, prestataire externe (Yango ou autre), retrait (désactivé au MVP).

### 2.4 Commande pour soi / pour un proche
- **BR-CMD-01** Le tunnel sépare strictement les coordonnées **acheteur** et **destinataire**.
- **BR-CMD-02** Téléphone acheteur : tout numéro international E.164 valide. Téléphone destinataire : numéro sénégalais (`+221`) obligatoire.
- **BR-CMD-03** Pour un proche : message cadeau optionnel (≤ 280 caractères), option « masquer les prix sur le bon de livraison », option « c'est une surprise » (on n'évoque pas le contenu lors de l'appel au destinataire).
- **BR-CMD-04** Le payeur `recipient` implique le paiement à la livraison. Le payeur `buyer` hors Sénégal implique en pratique `before_dispatch` (arrangement direct / Mobile Money), sauf choix explicite « mon proche paie à la livraison ».
- **BR-CMD-05** Quantité max par ligne : 10 ; articles max par commande : 20 (configurables dans `shop_settings`).
- **BR-CMD-06** Un téléphone acheteur ne peut pas avoir plus de 2 commandes `pending_confirmation` simultanées (configurable).

### 2.5 Confirmation anti-commandes fantômes
- **BR-CNF-01** Toute commande web naît en `pending_confirmation` avec une échéance `confirmation_expires_at = placed_at + 24 h` (configurable).
- **BR-CNF-02** Passage à `confirmed` : uniquement si l'acheteur a confirmé (lien de confirmation, message WhatsApp avec code, appel admin). Méthode et horodatage enregistrés.
- **BR-CNF-03** Passage à `out_for_delivery` : uniquement si le destinataire a été joint (`recipient_confirmed_at`), ou si destinataire = acheteur (`same_as_buyer`).
- **BR-CNF-04** Si paiement `before_dispatch` : `payment_status = paid` obligatoire avant `out_for_delivery`.
- **BR-CNF-05** Non confirmée à l'échéance → annulation automatique `unconfirmed_timeout`, libération du stock.
- **BR-CNF-06** Réputation : un téléphone avec ≥ 2 incidents (expirations non confirmées + livraisons échouées) passe en `require_prepayment` (désactivable par l'admin). `blocked` → commande refusée avec renvoi vers WhatsApp.
- **BR-CNF-07** Les commandes créées par l'admin (prises par téléphone/WhatsApp) sont réputées confirmées par l'acheteur (`admin_created`), mais BR-CNF-03 s'applique toujours.

### 2.6 Paiement (MVP manuel, API plus tard)
- **BR-PAY-01** Méthodes MVP : `cash_on_delivery` (espèces, Wave ou Orange Money remis au livreur), `mobile_money_manual` (transfert Wave/OM vers le numéro marchand, vérifié par l'admin), `bank_transfer_manual`.
- **BR-PAY-02** Un paiement manuel est enregistré par un admin (montant, méthode, référence de transaction, preuve optionnelle).
- **BR-PAY-03** Méthodes futures prévues dans le schéma : `wave`, `orange_money`, `card_aggregator` (PayDunya/CinetPay).
- **BR-PAY-04** Le statut de paiement d'une commande est **dérivé** des paiements réussis moins les remboursements.

### 2.7 Politique et informations reprises de l'existant ([À CONFIRMER] juridiquement)
Horaires lundi–samedi 8 h–20 h ; retours sous 7 jours si produit non ouvert ; persona de l'assistant : « Arame ».

---

## 3. Stack finale et stratégie de déploiement

### 3.1 Stack
| Brique | Choix | Justification courte |
|---|---|---|
| Langage | TypeScript (strict) partout | Un seul langage pour un développeur, types partagés front/back/admin. |
| Framework web | Next.js (App Router, RSC) | Rendu serveur/ISR, très peu de JS client, SEO, Server Actions. |
| Admin / CMS | Payload CMS 3 (dans l'app Next.js) | Admin générée et personnalisable, upload d'images, localisation champ par champ, contrôle d'accès, licence MIT. |
| Cœur commerce | Modules maison (stock, panier, commandes, paiements, livraison) | Invariants critiques sous contrôle direct, garantis par SQL. |
| Base de données | PostgreSQL 17 | ACID, contraintes CHECK, verrous de ligne, JSONB. |
| ORM / migrations | Drizzle ORM + drizzle-kit (commerce, auth) ; migrations Payload (cms) | Migrations SQL versionnées, requêtes paramétrées. |
| Auth clientes | Better Auth (téléphone + mot de passe, email optionnel, OTP plus tard) | Séparée de l'auth admin, stockée dans notre Postgres. |
| Auth admin | Auth Payload + Cloudflare Access sur `/admin` | Deux verrous indépendants. |
| Stockage médias | API S3 : Cloudflare R2 (prod), MinIO (local) | Interchangeable, pas de frais de sortie sur R2. |
| CDN / WAF / anti-bot | Cloudflare (PoP à Dakar), Turnstile | Latence locale, protection gratuite. |
| Emails | Resend (adaptateur), Mailpit en local | Tier gratuit, remplaçable (SMTP). |
| WhatsApp | MVP : liens click-to-chat `wa.me` pré-remplis ; Phase 4 : WhatsApp Cloud API | Zéro coût et zéro validation Meta au MVP. |
| IA | Gemini 3.1 Flash-Lite (`gemini-3.1-flash-lite`) via `@google/genai` (`>= 3.5.0`, Interactions API `v1`, `store: false`), derrière le port `LlmProvider` | Choix validé ; quotas larges ; coût maîtrisé ; function calling + sortie structurée. |
| Jobs | Outbox PostgreSQL + processeur (`FOR UPDATE SKIP LOCKED`), déclenché par tick HTTP ou boucle in-process | Fonctionne en scale-to-zero (gratuit) comme en conteneur permanent. |
| Rate limiting | Port `RateLimiter` : Postgres (MVP), Upstash Redis (prod), mémoire (dev) | Pas d'infrastructure obligatoire au départ. |
| Observabilité | Sentry, logs JSON (pino), sonde `/api/health`, monitoring externe | Tiers gratuits. |
| Analytics | Umami ou Plausible (sans cookies) | Pas de bandeau cookies nécessaire. |
| i18n | next-intl (interface) + localisation Payload (contenus), locales `fr` (défaut) et `wo` | Structure prête, wolof non prioritaire. |
| Tests | Vitest, fast-check, Testcontainers, Playwright, Lighthouse CI | Couverture du domaine, de la concurrence et des parcours mobiles. |
| Gestionnaire de paquets | pnpm | Rapide, lockfile strict. |

### 3.2 Unité de déploiement
Une **image Docker** unique (Next.js `output: 'standalone'` + Payload) qui démarre en deux rôles selon `APP_ROLE` :
- `web` : sert le site, l'admin et l'API ;
- `worker` (optionnel) : boucle de traitement de l'outbox et des tâches planifiées.

Au MVP, un seul conteneur `web`, avec des tâches déclenchées par tick HTTP. L'image est portable sur Cloud Run, Fly.io, Railway, Koyeb ou un VPS.

### 3.3 Paliers d'environnement
| Élément | Local | Test / MVP (gratuit) | Production | Montée en charge |
|---|---|---|---|---|
| App | `docker compose` | **Google Cloud Run** (`europe-west1`, min 0, max 2) — alternative : Koyeb free | Cloud Run min 1 (ou Fly.io Paris / Railway UE) | Cloud Run autoscale + `APP_ROLE=worker` séparé |
| Base | Postgres 17 (conteneur) | Neon Free (Francfort) | Neon Launch (PITR 7 j) | Neon Scale ou Cloud SQL |
| Médias | MinIO | R2 (≤ 10 Go gratuits) | R2 | R2 + Cloudflare Images |
| Emails | Mailpit | Resend free (3 000/mois) | Resend payant si besoin | idem |
| Jobs | `in_process` | `http_tick` (Cloud Scheduler ou Cloudflare Cron, toutes les minutes) | `http_tick` ou `in_process` | worker dédié |
| Rate limit | `memory` | `postgres` | `upstash` | `upstash` |
| CDN/WAF | — | Cloudflare Free | Cloudflare Free/Pro | Pro |
| Coût mensuel estimé | 0 € | **0 à 5 €** | **15 à 40 €** | 60 à 150 € |

Notes :
- En min 0, le démarrage à froid prend environ 2 à 5 s. Il est masqué pour le catalogue par le cache Cloudflare (`s-maxage` + `stale-while-revalidate`).
- Le free tier de Neon suspend le calcul après inactivité (réveil < 1 s).
- Passer d'un palier à l'autre = changer des variables d'environnement et l'hébergeur. **Aucune modification de code.**
- Domaine [À CONFIRMER] (`namplee.sn` ou `namplee.com`).

### 3.4 Cache et fraîcheur des données
- Pages catalogue et produit : ISR (`revalidate = 300`) + revalidation à la demande par tags (`product:{id}`, `catalog`), plus purge Cloudflare via le port `CdnPurger` lors des modifications admin.
- **Le stock affiché sur une fiche produit n'est jamais servi depuis le cache** : composant îlot qui appelle `GET /api/availability?variants=…` (`Cache-Control: no-store`, réponse JSON minimale).
- L'événement `stock.availability_changed` (passage par 0 ou par le seuil bas) déclenche la revalidation des tags catalogue, pour respecter BR-STK-02.
- Panier, checkout, compte et admin : toujours dynamiques (`no-store`).
- Multi-instances : au MVP `max-instances ≤ 2` avec TTL court. En production, gestionnaire de cache partagé (Redis) si plus de 2 instances.

---

## 4. Architecture modulaire

### 4.1 Principes
- **Monolithe modulaire** : un dépôt, une application, des modules métier isolés.
- **Architecture hexagonale** : domaine pur, ports (interfaces), adaptateurs (implémentations).
- **Règle de propriété des données** :
  - données de **contenu/configuration** éditées en CRUD (produits, variantes, médias, ingrédients, zones, livreurs, réglages, textes légaux) → schéma `cms` géré par **Payload** ;
  - données **transactionnelles à invariants** (stock, paniers, commandes, livraisons, paiements, documents, outbox, IA) → schéma `commerce` géré par **Drizzle** ;
  - comptes clientes → schéma `auth` (Better Auth, migrations générées vers Drizzle).
- **Aucune clé étrangère inter-schémas** : les références `commerce → cms` (ex. `variant_id`) sont des UUID applicatifs, vérifiées par le domaine et par un job de réconciliation nocturne.

### 4.2 Modules
| Module | Responsabilité | Données |
|---|---|---|
| `catalog` | Lecture du catalogue (via `CatalogReader`), règles de publication, tri par disponibilité | `cms.*` (lecture) |
| `inventory` | Niveaux de stock, réservations, fabrications, corrections, journal | `commerce.inventory_levels`, `stock_movements`, `production_batches`, `back_in_stock_requests` |
| `cart` | Panier, calcul de prix (`CartPricingService`), devis | `commerce.carts`, `cart_items` |
| `orders` | Soumission, machine à états, confirmation, réputation | `commerce.orders`, `order_items`, `order_events`, `contact_reputation`, `document_sequences` |
| `fulfillment` | Expéditions, livreurs internes, prestataires (Yango), encaissements livreur | `commerce.shipments` ; `cms.delivery_zones`, `couriers`, `delivery_providers` (lecture) |
| `payments` | Paiements manuels et API, webhooks, remboursements | `commerce.payments`, `payment_webhook_events` |
| `customers` | Profils, destinataires enregistrés, consentements | `auth.*`, `commerce.customer_profiles`, `saved_recipients`, `consent_records` |
| `notifications` | Rendu de modèles, envoi multi-canal, journal | `commerce.notifications` ; `cms.message_templates` (lecture) |
| `assistant` | Orchestration IA, outils, validateur, quotas | `commerce.chat_sessions`, `chat_messages`, `assistant_usage_daily` |
| `legal` | Profil d'entreprise, documents commerciaux (reçus, factures), pages légales | `commerce.commercial_documents` ; `cms.business_profile`, `legal_documents` |
| `shared` | Noyau partagé : `Money` (XOF), `Id` (UUIDv7), `Result`, erreurs typées, `Clock`, `PhoneNumber` (E.164) | — |

Un module n'accède **jamais** aux tables d'un autre module : il passe par l'interface applicative publique de ce module.

### 4.3 Arborescence cible
```
namplee_boutique/
  docs/ (ARCHITECTURE.md, PLAN_VIE_REELLE.md, assets/brand/, adr/)
  src/
    app/
      (storefront)/[[...locale]]/ ... pages publiques
      (payload)/admin/ ...           admin Payload + vues "Atelier"
      api/                          route handlers (availability, assistant, webhooks, jobs/tick, health)
    modules/<module>/
      domain/        entités, value objects, règles pures (aucun import framework)
      application/   cas d'usage (services), dépendant uniquement des ports
      ports/         interfaces
      index.ts       API publique du module
    adapters/
      db/drizzle/              schéma commerce+auth, repositories, UnitOfWork
      cms/payload/             collections, globals, hooks, vues admin, CatalogReader
      payments/manual/         (Phase 4 : wave/, orange-money/, paydunya/)
      delivery/manual/         (Phase 4 : yango/)
      notifications/{email-resend,email-smtp,console,whatsapp-click-to-chat,whatsapp-cloud}/
      storage/s3/
      llm/gemini/
      ratelimit/{postgres,upstash,memory}/
      bot/turnstile/
      cdn/cloudflare/
      auth/better-auth/
    config/
      env.ts         validation Zod des variables d'environnement (échec au démarrage si invalide)
      container.ts   composition root : choix des adaptateurs selon l'environnement
    ui/              design system (tokens, composants)
    i18n/            messages fr.json, wo.json
  migrations/
    cms/             migrations Payload
    commerce/        migrations drizzle-kit (commerce + auth)
  seeds/             scripts de seed idempotents (hors migrations)
  tests/{unit,integration,e2e,ai-evals}/
  docker/            Dockerfile, compose.yaml
```
Les frontières sont vérifiées en CI par `dependency-cruiser` : interdiction pour `modules/*/domain|application` d'importer `next`, `payload`, `drizzle-orm`, `@google/genai`, `src/adapters/**`, `process.env`, ainsi que les modules frères (seul `modules/<autre>/index.ts` est autorisé).

### 4.4 Ports (contrats)
Contrats indicatifs, à implémenter tels quels (noms et sémantique figés, signatures exactes ajustables sans changer le sens) :
```ts
interface UnitOfWork { run<T>(fn: (tx: Tx) => Promise<T>, opts?: { lockTimeoutMs?: number; statementTimeoutMs?: number }): Promise<T> }
interface CatalogReader {
  getSellableVariants(ids: VariantId[]): Promise<SellableVariant[]>   // prix, statut, noms (fr) pour le calcul
  listProducts(q: ProductQuery, locale: Locale): Promise<ProductSummary[]>
  getProductBySlug(slug: string, locale: Locale): Promise<ProductDetail | null>
}
interface ShippingConfigReader { listActiveZones(): Promise<Zone[]>; getZone(id: ZoneId): Promise<Zone | null> }
interface InventoryRepository {
  reserve(tx: Tx, orderId: OrderId, lines: Line[]): Promise<ReserveResult>      // tout ou rien
  release(tx: Tx, orderId: OrderId, lines: Line[]): Promise<void>
  dispatch(tx: Tx, orderId: OrderId, lines: Line[]): Promise<void>
  restockReturn(tx: Tx, orderId: OrderId, lines: Line[]): Promise<void>
  recordProduction(tx: Tx, batch: NewBatch): Promise<void>
  adjust(tx: Tx, variantId: VariantId, countedOnHand: number, reason: string, actor: Actor): Promise<void>
  getAvailability(ids: VariantId[]): Promise<Map<VariantId, Availability>>
  ensureLevel(variantId: VariantId, sku: string): Promise<void>
}
interface PaymentProvider {
  readonly code: 'manual' | 'wave' | 'orange_money' | 'paydunya' | 'cinetpay'
  initiate(i: InitiatePaymentInput): Promise<{ kind: 'instructions'; text: string } | { kind: 'redirect'; url: string; providerReference: string }>
  verify(providerReference: string): Promise<ProviderPaymentStatus>
  parseWebhook(raw: RawHttpRequest): Promise<VerifiedWebhookEvent>   // DOIT vérifier la signature
  refund(i: RefundInput): Promise<ProviderRefundResult>
}
interface DeliveryProvider {
  readonly code: string; readonly mode: 'manual' | 'api'
  createShipment(i: CreateShipmentInput): Promise<{ reference?: string; trackingUrl?: string; costXof?: number }>
  getStatus(reference: string): Promise<ShipmentStatusUpdate | null>
  cancel(reference: string): Promise<void>
}
interface NotificationChannel { readonly channel: 'email' | 'whatsapp' | 'sms'; send(m: { templateKey: string; locale: Locale; to: string; variables: Record<string, string> }): Promise<{ providerMessageId?: string }> }
interface MediaStorage { put(key: string, body: Uint8Array, contentType: string): Promise<void>; publicUrl(key: string, t?: ImageTransform): string; delete(key: string): Promise<void> }
interface LlmProvider { generate(r: LlmRequest): Promise<LlmResponse> }   // tools, responseSchema, temperature, maxOutputTokens, timeoutMs ; renvoie toolCalls | json + usage
interface RateLimiter { consume(key: string, limit: number, windowSec: number): Promise<{ allowed: boolean; retryAfterSec: number }> }
interface BotVerifier { verify(token: string, ip: string): Promise<boolean> }
interface CdnPurger { purgeUrls(urls: string[]): Promise<void> }
interface Clock { now(): Date }
interface IdGenerator { uuidv7(): string }
```

### 4.5 Composition root (`src/config/container.ts`)
Sélection des adaptateurs par variables d'environnement :

| Variable | Valeurs | MVP |
|---|---|---|
| `PAYMENT_PROVIDERS` | `manual`, `wave`, `orange_money`, `paydunya`, `cinetpay` (liste) | `manual` |
| `DELIVERY_PROVIDERS` | `manual`, `yango` | `manual` |
| `EMAIL_PROVIDER` | `resend`, `smtp`, `console` | `resend` (prod), `console`/`smtp` vers Mailpit (local) |
| `WHATSAPP_PROVIDER` | `click_to_chat`, `cloud_api` | `click_to_chat` |
| `STORAGE_PROVIDER` | `s3` | `s3` |
| `LLM_PROVIDER` | `gemini` | `gemini` |
| `RATE_LIMITER` | `memory`, `postgres`, `upstash` | `postgres` |
| `JOB_RUNNER` | `http_tick`, `in_process` | `http_tick` |
| `CDN_PURGER` | `none`, `cloudflare` | `cloudflare` |

Remplacer une technologie = écrire un nouvel adaptateur conforme au port + changer une variable. Le domaine ne change pas.

### 4.6 Outbox et tâches
- Chaque cas d'usage qui doit provoquer un effet externe insère un `outbox_events` **dans sa transaction**.
- Le processeur (`processOutbox`) sélectionne un lot `status='pending' AND next_attempt_at <= now()` avec `FOR UPDATE SKIP LOCKED LIMIT 20`, passe les lignes en `processing` avec `locked_until`, exécute les handlers idempotents, puis passe en `done`. En cas d'échec : backoff exponentiel (1 min, 5 min, 30 min, 2 h, 12 h), puis `dead` après 6 tentatives, avec alerte email au propriétaire.
- Déclenchement : `POST /api/internal/jobs/tick`, authentifié par `JOBS_TICK_SECRET` (en-tête `Authorization: Bearer`) ou OIDC Cloud Scheduler, appelé chaque minute. Il exécute :
  - `processOutbox` ;
  - `expireUnconfirmedOrders` ;
  - `purgeChatLogs` (quotidien) ;
  - `reconcileInventory` (quotidien) ;
  - `cleanupCarts` (quotidien).

  Chaque exécution est tracée dans `scheduled_job_runs`.
- Événements définis : `order.placed`, `order.confirmed`, `order.cancelled`, `order.out_for_delivery`, `order.delivered`, `order.delivery_failed`, `payment.recorded`, `stock.replenished`, `stock.availability_changed`, `catalog.changed`.

---

## 5. Migrations et portabilité de la base

### 5.1 Outils et ordre
1. `payload migrate` (schéma `cms`), fichiers dans `migrations/cms/`.
2. `drizzle-kit migrate` (schémas `auth` et `commerce`), fichiers SQL dans `migrations/commerce/`.
3. Script unique `pnpm db:migrate` qui enchaîne 1 puis 2 et échoue au premier problème.

### 5.2 Règles
- **Jamais** de `push` / synchronisation automatique de schéma hors développement local. En CI et en production : uniquement des migrations versionnées.
- Une migration appliquée n'est **jamais modifiée** ; on en crée une nouvelle.
- Stratégie **expand → migrate → contract** : toute migration est rétrocompatible avec la version N−1 du code (déploiements sans interruption, rollback d'image possible).
- Chaque migration a un `down` quand c'est faisable ; sinon un commentaire `-- irréversible : raison`.
- Les **seeds** sont des scripts idempotents séparés (`seeds/`), jamais dans les migrations. Les migrations de données volumineuses sont des scripts dédiés.
- La CI applique toutes les migrations sur une base vide, puis vérifie l'absence de dérive (`drizzle-kit check` / génération à vide).
- Avant chaque déploiement en production : migration testée sur une **branche Neon** copiée de la production.
- Commande de release du déploiement : `pnpm db:migrate` avant le basculement du trafic.

### 5.3 Portabilité
- Types : `text` + `CHECK (... IN ...)` au lieu des `ENUM` Postgres ; `uuid` (UUIDv7 généré par l'application) ; `timestamptz` en UTC ; montants `integer`.
- **Aucune logique métier en procédures stockées.** Les invariants sont des contraintes déclaratives (CHECK, UNIQUE, FK) ; la logique vit en TypeScript.
- SQL spécifique à Postgres limité et isolé dans les repositories : index partiels, `FOR UPDATE SKIP LOCKED` (aussi supporté par MySQL 8), `jsonb`.
- Les repositories sont le **seul** endroit contenant du SQL.

---

## 6. Modèle de données

Conventions communes : PK `id uuid` (UUIDv7) sauf mention contraire ; `created_at timestamptz NOT NULL DEFAULT now()` ; `updated_at timestamptz NOT NULL` sur les tables mutables ; noms en `snake_case`.

### 6.1 Schéma `cms` (Payload — collections et globals)
Payload est configuré avec `idType: 'uuid'`, `localization: { locales: ['fr','wo'], defaultLocale: 'fr', fallback: true }`, admin i18n en français. Les tables physiques sont générées par Payload ; ci-dessous le modèle logique (L = champ localisé).

**`admins`** (auth Payload)
- email (unique), name, phone_e164
- role ∈ {`owner`, `manager`, `atelier`}, active (bool)
- Config d'auth : `maxLoginAttempts: 5`, `lockTime: 15 min`, expiration de session 8 h, cookies `Secure`, `HttpOnly`, `SameSite=Lax`, clés API désactivées.

**`products`**
- slug (unique, généré depuis le nom fr, modifiable)
- status ∈ {`draft`, `active`, `archived`}
- name L*, tagline L (≤ 90), short_description L (≤ 200), description L (rich text)
- for_whom (multi) ∈ {`corps`, `cheveux`, `mains_pieds`, `toute_la_famille`}
- needs (multi) ∈ {`hydratation`, `nutrition`, `peaux_rugueuses`, `imperfections`, `parfum`, `cheveux_secs`}
- benefits L : liste d'allégations approuvées (≤ 120 caractères chacune, max 6)
- usage L (rich text), precautions L (rich text), storage_advice L, scent L, texture L
- key_ingredients : relation ordonnée vers `ingredients` (max 6, pour l'affichage)
- composition : relation ordonnée vers `ingredients` (ordre INCI), composition_complete (bool)
- gallery : liste ordonnée de `media` (la première image est l'image principale)
- is_new (bool, badge « Nouveauté »), merch_position (int), categories (relation), related_products (relation)
- faq L : liste de {question, réponse}
- seo : title L, description L, og_image
- made_in (défaut « Fait à la main à Dakar »)
- Suppression interdite (access `delete: false`).

**`product_variants`**
- product (relation, requis), sku (unique, format `NMP-<CODE>-<NNN>`)
- format_label L (ex. « Pot 250 g »)
- packaging ∈ {`pot_plastique`, `bocal_verre`, `autre`}
- net_quantity (int, NULL tant qu'inconnu), unit ∈ {`g`, `ml`}
- price_xof (int > 0, requis), compare_at_price_xof (int nullable, > price_xof)
- weight_g (int nullable), is_default (bool), position (int)
- status ∈ {`active`, `archived`}
- Hook `afterChange` (création) → `inventory.ensureLevel(id, sku)`. Suppression interdite.

**`ingredients`**
- inci_name (unique), common_name L, local_names (texte, ex. « touloucouna »), role L, origin (texte nullable)
- organic_certified (bool), certificate (upload, **requis si** organic_certified)
- allergen_note L (nullable)

**`categories`** : name L, slug, position.

**`media`**
- Upload via l'adaptateur S3 ; alt L (fr requis), point focal
- Tailles : `card` 4:5 (480/768/1080 px), `thumb` 1:1 (160/320), `og` 1200×630
- Types autorisés : jpeg, png, webp, avif (**SVG interdit**) ; max 10 Mo ; ré-encodage avec suppression des métadonnées EXIF/GPS.

**`pages`** : slug, title L, blocks L (texte riche, image, citation, galerie), seo. Utilisée pour notre-histoire, faq, livraison-retours.

**`legal_documents`**
- type ∈ {`cgv`, `confidentialite`, `mentions_legales`, `livraison_retours`}
- version (texte, ex. `1.0.0`), content L, published_at, is_current
- Immuable une fois publié : toute modification crée une nouvelle version.

**`kb_articles`** : key ∈ {`livraison`, `zones`, `paiement`, `retours`, `confirmation`, `horaires`, `contact`, `conservation`}, title L, body L (texte brut ≤ 800 caractères), status.

**`message_templates`**
- key (cf. Annexe D), channel ∈ {`email`, `whatsapp`}, locale, subject, body (variables `{{...}}`)
- meta_template_name (nullable, Phase 4), approval_status ∈ {`not_required`, `pending`, `approved`, `rejected`}

**`delivery_zones`**
- code (unique, ex. `DKR`), name L, communes (liste de textes affichés dans le checkout)
- fee_xof (int nullable), free_shipping_threshold_xof (int nullable), eta_min_hours, eta_max_hours (int nullable)
- active (bool ; validation : active ⇒ fee_xof et eta renseignés), position.

**`couriers`** : name, phone_e164, type ∈ {`internal`, `freelance`}, active, notes.

**`delivery_providers`**
- code ∈ {`yango`, `other`}, name, mode ∈ {`manual`, `api`}
- tracking_url_template (nullable), active
- Les identifiants d'API éventuels sont en variables d'environnement, jamais dans le CMS.

**Global `business_profile`** (statut juridique évolutif)
- legal_status ∈ {`individual_unregistered`, `entreprise_individuelle`, `suarl`, `sarl`, `sas`, `gie`} (défaut `individual_unregistered`)
- trade_name (« Namp'lee »), legal_name (nullable), responsible_person_name (requis)
- address_line, city (« Dakar »), country (« SN »), phones (liste E.164), contact_email
- rccm (nullable), ninea (nullable)
- tax_regime ∈ {`none`, `cgu`, `reel_simplifie`, `reel_normal`} (défaut `none`)
- vat_registered (bool, défaut false), vat_rate_bps (défaut 1800), prices_include_tax (bool, défaut true)
- cdp_declaration_ref (nullable), arp_reference (nullable)
- hosting_mention (texte requis : hébergeur et adresse)
- receipt_footer L, invoice_footer L, effective_from (date)
- Validation : legal_status ≠ `individual_unregistered` ⇒ rccm et ninea requis. Toute modification est auditée.

**Global `shop_settings`**
- display_name, whatsapp_numbers (liste {e164, label, primary}), contact_email, opening_hours L
- confirmation_window_hours (24), max_unconfirmed_orders_per_phone (2), reputation_incident_threshold (2)
- max_qty_per_line (10), max_items_per_order (20), low_stock_default_threshold (5)
- order_number_prefix (« NMP »), pickup_enabled (false), announcement_bar L (nullable)
- assistant_enabled (false jusqu'à la Phase 3), assistant_persona_name (« Arame »), ai_daily_token_budget (int)
- back_in_stock_enabled (true), maintenance_mode (false)

### 6.2 Schéma `auth` (Better Auth)
Tables générées par Better Auth (`user`, `session`, `account`, `verification`) avec le plugin `phoneNumber`.
- `user.phone_number` est unique et obligatoire pour les clientes ; l'email est optionnel.
- **Piège** : si la bibliothèque exige un email, générer un email technique `{uuid}@phone.invalid`, marqué non vérifié, et ne **jamais** l'utiliser pour envoyer des messages.
- Hachage des mots de passe : scrypt (défaut de Better Auth).
- Le schéma est généré en Drizzle par la CLI Better Auth et migré par drizzle-kit (§5.1).

### 6.3 Schéma `commerce` (Drizzle) — pseudo-DDL normatif
```sql
-- ===== STOCK =====
inventory_levels (
  variant_id uuid PRIMARY KEY,            -- = cms.product_variants.id (pas de FK inter-schéma)
  sku text NOT NULL UNIQUE,
  on_hand integer NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  low_stock_threshold integer NULL CHECK (low_stock_threshold >= 0),
  version integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL,
  CHECK (reserved <= on_hand)
)
production_batches (
  id uuid PK, variant_id uuid NOT NULL REFERENCES inventory_levels(variant_id),
  lot_code text NOT NULL UNIQUE,          -- NMP-<CODE>-<AAMMJJ>-<n>, proposé automatiquement
  quantity integer NOT NULL CHECK (quantity > 0),
  produced_on date NOT NULL, best_before date NULL, pao_months smallint NULL CHECK (pao_months > 0),
  notes text NULL, created_by_admin_id text NOT NULL, created_at
)
stock_movements (                          -- journal en ajout seul : INSERT/SELECT uniquement pour le rôle applicatif
  id uuid PK, variant_id uuid NOT NULL REFERENCES inventory_levels(variant_id),
  kind text NOT NULL CHECK (kind IN ('production','reservation','reservation_release','dispatch','return_restock','adjustment','loss')),
  on_hand_delta integer NOT NULL, reserved_delta integer NOT NULL,
  CHECK (on_hand_delta <> 0 OR reserved_delta <> 0),
  order_id uuid NULL REFERENCES orders(id), batch_id uuid NULL REFERENCES production_batches(id),
  actor_type text NOT NULL CHECK (actor_type IN ('admin','customer','system')), actor_id text NULL,
  reason text NULL, CHECK (kind NOT IN ('adjustment','loss') OR reason IS NOT NULL),
  created_at
)  -- index (variant_id, created_at DESC), (order_id)
back_in_stock_requests (
  id uuid PK, variant_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email','whatsapp')),
  contact text NOT NULL,                  -- email normalisé (minuscules) ou E.164
  locale text NOT NULL DEFAULT 'fr', consent_at timestamptz NOT NULL, consent_text_version text NOT NULL,
  status text NOT NULL CHECK (status IN ('waiting','notified','cancelled')),
  notified_at timestamptz NULL, unsubscribe_token_hash text NOT NULL, created_at
)  -- UNIQUE (variant_id, contact) WHERE status = 'waiting'

-- ===== PANIER =====
carts (
  id uuid PK, token_hash text NULL UNIQUE, customer_user_id text NULL,
  locale text NOT NULL DEFAULT 'fr',
  status text NOT NULL CHECK (status IN ('active','converted','abandoned')),
  converted_order_id uuid NULL, expires_at timestamptz NOT NULL, created_at, updated_at,
  CHECK (token_hash IS NOT NULL OR customer_user_id IS NOT NULL)
)  -- UNIQUE (customer_user_id) WHERE status = 'active'
cart_items (
  cart_id uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE, variant_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  added_via text NOT NULL CHECK (added_via IN ('ui','assistant')),
  created_at, updated_at, PRIMARY KEY (cart_id, variant_id)
)  -- aucun prix stocké dans le panier

-- ===== COMMANDES =====
orders (
  id uuid PK, order_number text NOT NULL UNIQUE,           -- NMP-2026-000123
  channel text NOT NULL CHECK (channel IN ('web','assistant','whatsapp','phone','admin')),
  customer_user_id text NULL, locale text NOT NULL DEFAULT 'fr',
  status text NOT NULL CHECK (status IN ('pending_confirmation','confirmed','preparing','ready_for_dispatch',
         'out_for_delivery','delivered','delivery_failed','cancelled','returned')),
  version integer NOT NULL DEFAULT 0,
  -- Acheteur
  buyer_name text NOT NULL, buyer_phone_e164 text NOT NULL, buyer_email text NULL,
  buyer_country_code char(2) NOT NULL, buyer_whatsapp boolean NOT NULL DEFAULT true,
  -- Destinataire
  is_for_someone_else boolean NOT NULL, is_surprise boolean NOT NULL DEFAULT false,
  recipient_name text NOT NULL,
  recipient_phone_e164 text NOT NULL CHECK (recipient_phone_e164 LIKE '+221%'),
  recipient_alt_phone_e164 text NULL,
  delivery_zone_id text NOT NULL, delivery_zone_name text NOT NULL,          -- instantané
  delivery_commune text NOT NULL, delivery_neighborhood text NOT NULL,
  delivery_landmark text NOT NULL,                                           -- point de repère obligatoire
  delivery_address_line text NULL, delivery_lat numeric(9,6) NULL, delivery_lng numeric(9,6) NULL,
  delivery_instructions text NULL CHECK (length(delivery_instructions) <= 500),
  preferred_delivery_slot text NOT NULL DEFAULT 'anytime' CHECK (preferred_delivery_slot IN ('morning','afternoon','evening','anytime')),
  gift_message text NULL CHECK (length(gift_message) <= 280),
  hide_prices_on_slip boolean NOT NULL DEFAULT false,
  -- Confirmation
  buyer_confirmed_at timestamptz NULL,
  buyer_confirmation_method text NULL CHECK (buyer_confirmation_method IN ('link','whatsapp','phone_call','in_person','admin_created')),
  recipient_confirmed_at timestamptz NULL,
  recipient_confirmation_method text NULL CHECK (recipient_confirmation_method IN ('phone_call','whatsapp','same_as_buyer')),
  confirmation_expires_at timestamptz NOT NULL,
  confirmation_token_hash text NULL,       -- SHA-256 d'un jeton aléatoire de 32 octets
  confirmation_code_hash text NULL,        -- SHA-256 d'un code à 4 chiffres (message WhatsApp)
  -- Paiement
  payer text NOT NULL CHECK (payer IN ('buyer','recipient')),
  payment_method text NOT NULL CHECK (payment_method IN ('cash_on_delivery','mobile_money_manual','bank_transfer_manual','wave','orange_money','card_aggregator')),
  payment_timing text NOT NULL CHECK (payment_timing IN ('on_delivery','before_dispatch')),
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','pending_verification','paid','partially_refunded','refunded','voided')),
  CHECK (payer = 'buyer' OR payment_timing = 'on_delivery'),
  -- Montants (XOF entiers, TTC)
  currency char(3) NOT NULL DEFAULT 'XOF' CHECK (currency = 'XOF'),
  subtotal_xof integer NOT NULL CHECK (subtotal_xof >= 0),
  discount_xof integer NOT NULL DEFAULT 0 CHECK (discount_xof >= 0),
  shipping_fee_xof integer NOT NULL CHECK (shipping_fee_xof >= 0),
  tax_included_xof integer NOT NULL DEFAULT 0 CHECK (tax_included_xof >= 0),
  total_xof integer NOT NULL CHECK (total_xof = subtotal_xof - discount_xof + shipping_fee_xof),
  pricing_snapshot jsonb NOT NULL,          -- frais de zone, seuil, version des réglages, quote_hash
  -- Légal / anti-abus
  terms_version text NOT NULL, privacy_version text NOT NULL, accepted_terms_at timestamptz NOT NULL,
  idempotency_key uuid NOT NULL UNIQUE, request_fingerprint text NOT NULL,
  client_ip_hash text NULL, risk_flags text[] NOT NULL DEFAULT '{}',
  cancel_reason text NULL CHECK (cancel_reason IN ('buyer_request','unconfirmed_timeout','unreachable','out_of_stock','fraud_suspected','admin_other')),
  cancel_note text NULL, internal_notes text NULL,
  placed_at timestamptz NOT NULL, confirmed_at timestamptz NULL, dispatched_at timestamptz NULL,
  delivered_at timestamptz NULL, cancelled_at timestamptz NULL, created_at, updated_at,
  -- Garde-fous d'état (filet de sécurité ; la machine à états applicative est la première barrière)
  CHECK (status IN ('pending_confirmation','cancelled') OR buyer_confirmed_at IS NOT NULL),
  CHECK (status NOT IN ('out_for_delivery','delivered') OR recipient_confirmed_at IS NOT NULL),
  CHECK (NOT (payment_timing = 'before_dispatch' AND status IN ('out_for_delivery','delivered') AND payment_status <> 'paid')),
  CHECK (status <> 'delivered' OR payment_status IN ('paid','partially_refunded','refunded')),
  CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL),
  CHECK (is_for_someone_else OR recipient_confirmation_method IS NULL OR recipient_confirmation_method = 'same_as_buyer')
)  -- index : (status, created_at), (buyer_phone_e164), (recipient_phone_e164), (customer_user_id),
   --         (confirmation_expires_at) WHERE status = 'pending_confirmation'
order_items (
  id uuid PK, order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  variant_id uuid NOT NULL, sku text NOT NULL, product_name text NOT NULL, format_label text NOT NULL,
  unit_price_xof integer NOT NULL CHECK (unit_price_xof > 0),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  line_total_xof integer NOT NULL CHECK (line_total_xof = unit_price_xof * quantity),
  UNIQUE (order_id, variant_id)
)
order_events (                              -- historique en ajout seul
  id uuid PK, order_id uuid NOT NULL REFERENCES orders(id),
  type text NOT NULL CHECK (type IN ('status_changed','buyer_confirmed','recipient_confirmed','contact_attempt',
       'payment_recorded','shipment_updated','notification_sent','note_added','risk_flagged')),
  from_status text NULL, to_status text NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('admin','customer','system')), actor_id text NULL,
  data jsonb NOT NULL DEFAULT '{}',         -- ex. contact_attempt : {target:'buyer'|'recipient', channel:'call'|'whatsapp', outcome:'reached'|'no_answer'|'wrong_number'}
  created_at
)
contact_reputation (
  phone_e164 text PRIMARY KEY,
  orders_count integer NOT NULL DEFAULT 0, delivered_count integer NOT NULL DEFAULT 0,
  unconfirmed_expired_count integer NOT NULL DEFAULT 0, failed_delivery_count integer NOT NULL DEFAULT 0,
  require_prepayment boolean NOT NULL DEFAULT false, blocked boolean NOT NULL DEFAULT false,
  blocked_reason text NULL, override_by_admin_id text NULL, updated_at
)
document_sequences (
  doc_type text NOT NULL CHECK (doc_type IN ('order','receipt','invoice','credit_note')),
  year integer NOT NULL, last_value integer NOT NULL DEFAULT 0,
  PRIMARY KEY (doc_type, year)
)  -- incrément sous verrou de ligne dans la transaction : numérotation sans trou

-- ===== LIVRAISON =====
shipments (
  id uuid PK, order_id uuid NOT NULL REFERENCES orders(id),
  attempt_no smallint NOT NULL DEFAULT 1, UNIQUE (order_id, attempt_no),
  method text NOT NULL CHECK (method IN ('internal_courier','external_provider','pickup')),
  courier_id text NULL, courier_name text NULL, courier_phone_e164 text NULL,       -- instantanés depuis cms.couriers
  provider_code text NULL, provider_reference text NULL, provider_tracking_url text NULL,
  status text NOT NULL CHECK (status IN ('pending_assignment','assigned','picked_up','delivered','failed','cancelled')),
  failure_reason text NULL CHECK (failure_reason IN ('recipient_unreachable','address_not_found','refused','recipient_absent','rescheduled','other')),
  cost_xof integer NULL CHECK (cost_xof >= 0),                 -- coût payé au livreur/prestataire (≠ frais client)
  cash_to_collect_xof integer NOT NULL DEFAULT 0 CHECK (cash_to_collect_xof >= 0),
  cash_collected_xof integer NULL CHECK (cash_collected_xof >= 0), cash_collected_at timestamptz NULL,
  cash_remitted_at timestamptz NULL, cash_remitted_to_admin_id text NULL,
  assigned_at timestamptz NULL, picked_up_at timestamptz NULL, delivered_at timestamptz NULL, failed_at timestamptz NULL,
  proof_note text NULL, proof_media_key text NULL, version integer NOT NULL DEFAULT 0, created_at, updated_at,
  CHECK (method <> 'internal_courier' OR status = 'pending_assignment' OR courier_id IS NOT NULL),
  CHECK (method <> 'external_provider' OR status = 'pending_assignment' OR provider_code IS NOT NULL),
  CHECK (status <> 'failed' OR failure_reason IS NOT NULL),
  CHECK (cash_remitted_at IS NULL OR cash_collected_at IS NOT NULL)
)  -- UNIQUE (order_id) WHERE status IN ('pending_assignment','assigned','picked_up')  (une seule expédition active)

-- ===== PAIEMENTS =====
payments (
  id uuid PK, order_id uuid NOT NULL REFERENCES orders(id),
  provider text NOT NULL CHECK (provider IN ('manual','wave','orange_money','paydunya','cinetpay')),
  method text NOT NULL CHECK (method IN ('cash','wave_transfer','orange_money_transfer','bank_transfer','other',
         'wave_checkout','orange_money_api','card')),
  direction text NOT NULL DEFAULT 'payment' CHECK (direction IN ('payment','refund')),
  amount_xof integer NOT NULL CHECK (amount_xof > 0), currency char(3) NOT NULL DEFAULT 'XOF',
  status text NOT NULL CHECK (status IN ('pending','succeeded','failed','cancelled')),
  payer_name text NULL, payer_phone_e164 text NULL,
  manual_reference text NULL, proof_media_key text NULL, recorded_by_admin_id text NULL,
  shipment_id uuid NULL REFERENCES shipments(id),
  provider_reference text NULL, provider_checkout_url text NULL, provider_payload jsonb NULL,
  idempotency_key uuid NOT NULL UNIQUE, succeeded_at timestamptz NULL, created_at, updated_at,
  CHECK (provider <> 'manual' OR recorded_by_admin_id IS NOT NULL),
  CHECK (status <> 'succeeded' OR succeeded_at IS NOT NULL)
)  -- UNIQUE (provider, provider_reference) WHERE provider_reference IS NOT NULL
payment_webhook_events (
  id uuid PK, provider text NOT NULL, provider_event_id text NOT NULL,
  payload jsonb NOT NULL, signature_valid boolean NOT NULL,
  received_at timestamptz NOT NULL, processed_at timestamptz NULL, processing_error text NULL,
  UNIQUE (provider, provider_event_id)
)

-- ===== CLIENTES =====
customer_profiles (
  user_id text PRIMARY KEY, preferred_locale text NOT NULL DEFAULT 'fr',
  marketing_email_opt_in boolean NOT NULL DEFAULT false, marketing_whatsapp_opt_in boolean NOT NULL DEFAULT false,
  created_at, updated_at, deleted_at timestamptz NULL, anonymized_at timestamptz NULL
)
saved_recipients (                          -- carnet « mes proches » (diaspora)
  id uuid PK, user_id text NOT NULL, label text NOT NULL,            -- ex. « Maman », « Tata Awa »
  recipient_name text NOT NULL, recipient_phone_e164 text NOT NULL CHECK (recipient_phone_e164 LIKE '+221%'),
  zone_id text NOT NULL, commune text NOT NULL, neighborhood text NOT NULL, landmark text NOT NULL,
  address_line text NULL, lat numeric(9,6) NULL, lng numeric(9,6) NULL, instructions text NULL,
  is_default boolean NOT NULL DEFAULT false, created_at, updated_at
)
consent_records (                           -- ajout seul : preuve des consentements
  id uuid PK,
  subject_type text NOT NULL CHECK (subject_type IN ('user','order_buyer','contact')), subject_ref text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('terms','privacy','marketing_email','marketing_whatsapp','back_in_stock')),
  granted boolean NOT NULL, document_version text NULL,
  source text NOT NULL CHECK (source IN ('checkout','account','back_in_stock_form','admin')),
  ip_hash text NULL, created_at
)

-- ===== DOCUMENTS COMMERCIAUX =====
commercial_documents (
  id uuid PK, order_id uuid NOT NULL REFERENCES orders(id),
  type text NOT NULL CHECK (type IN ('order_receipt','invoice','credit_note','delivery_slip')),
  number text NULL UNIQUE,                  -- NULL pour delivery_slip
  issued_at timestamptz NOT NULL,
  seller_snapshot jsonb NOT NULL, buyer_snapshot jsonb NOT NULL, lines_snapshot jsonb NOT NULL,
  totals_snapshot jsonb NOT NULL, legal_mentions text NOT NULL, storage_key text NULL, created_at,
  CHECK (type <> 'invoice' OR (seller_snapshot ? 'ninea' AND seller_snapshot ->> 'ninea' <> ''))
)

-- ===== ÉVÉNEMENTS / NOTIFICATIONS / TÂCHES =====
outbox_events (
  id uuid PK, event_type text NOT NULL, aggregate_type text NOT NULL, aggregate_id uuid NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','done','dead')),
  attempts smallint NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz NULL, last_error text NULL, created_at, processed_at timestamptz NULL
)  -- index (status, next_attempt_at)
notifications (
  id uuid PK, channel text NOT NULL CHECK (channel IN ('email','whatsapp','sms')),
  template_key text NOT NULL, locale text NOT NULL, recipient text NOT NULL, order_id uuid NULL,
  status text NOT NULL CHECK (status IN ('queued','sent','failed','skipped')),
  provider text NOT NULL, provider_message_id text NULL, error text NULL, created_at, sent_at timestamptz NULL
)
scheduled_job_runs (
  id uuid PK, job_name text NOT NULL, started_at timestamptz NOT NULL, finished_at timestamptz NULL,
  status text NOT NULL CHECK (status IN ('running','ok','error')), details jsonb NULL
)
rate_limit_buckets ( key text PRIMARY KEY, window_start timestamptz NOT NULL, count integer NOT NULL )

-- ===== ASSISTANT IA =====
chat_sessions (
  id uuid PK, customer_user_id text NULL, cart_id uuid NULL, locale text NOT NULL,
  ip_hash text NOT NULL, turnstile_verified_at timestamptz NOT NULL,
  message_count integer NOT NULL DEFAULT 0, tokens_in integer NOT NULL DEFAULT 0, tokens_out integer NOT NULL DEFAULT 0,
  flagged boolean NOT NULL DEFAULT false, flagged_reason text NULL, created_at, last_activity_at timestamptz NOT NULL
)
chat_messages (
  id uuid PK, session_id uuid NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant','tool')),
  content_redacted text NOT NULL,           -- téléphones/emails masqués
  intent text NULL, tool_calls jsonb NULL,
  validator_result text NULL CHECK (validator_result IN ('pass','repaired','fallback')),
  latency_ms integer NULL, tokens_in integer NULL, tokens_out integer NULL, created_at
)  -- purge automatique après 30 jours
assistant_usage_daily ( day date PRIMARY KEY, tokens_in bigint NOT NULL DEFAULT 0, tokens_out bigint NOT NULL DEFAULT 0,
  requests integer NOT NULL DEFAULT 0, fallbacks integer NOT NULL DEFAULT 0 )

-- ===== AUDIT =====
audit_log (                                 -- ajout seul
  id uuid PK, actor_type text NOT NULL, actor_id text NULL, action text NOT NULL,
  entity_type text NOT NULL, entity_id text NOT NULL, diff jsonb NULL, ip_hash text NULL, created_at
)
```

**Sémantique des mouvements de stock** (chaque mouvement modifie `inventory_levels` dans la même transaction) :

| kind | on_hand_delta | reserved_delta | Déclencheur |
|---|---|---|---|
| production | +q | 0 | « Nouvelle fabrication » |
| reservation | 0 | +q | Soumission de commande |
| reservation_release | 0 | −q | Annulation / expiration avant départ |
| dispatch | −q | −q | Passage en `out_for_delivery` |
| return_restock | +q | 0 | Retour en atelier (`returned`) d'un produit intact |
| adjustment | ±d | 0 | Inventaire physique (d = compté − on_hand ; refusé si compté < reserved) |
| loss | −q | 0 | Casse / perte (motif obligatoire) |

Invariant vérifié chaque nuit et en test : `on_hand = Σ on_hand_delta` et `reserved = Σ reserved_delta` par variante. Tout écart ouvre une alerte au propriétaire.

**Privilèges SQL** : le rôle applicatif n'a que `INSERT, SELECT` sur `stock_movements`, `order_events`, `consent_records` et `audit_log`. Les migrations utilisent un rôle propriétaire distinct.

---

## 7. Machines à états

### 7.1 Commande
```mermaid
stateDiagram-v2
  [*] --> pending_confirmation : soumission web (stock réservé)
  [*] --> confirmed : création admin (acheteur = admin_created)
  pending_confirmation --> confirmed : acheteur confirme
  pending_confirmation --> cancelled : expiration / demande / admin
  confirmed --> preparing
  preparing --> ready_for_dispatch
  ready_for_dispatch --> out_for_delivery : destinataire joint + (prépayé => payé) ; stock décompté
  confirmed --> cancelled
  preparing --> cancelled
  ready_for_dispatch --> cancelled
  out_for_delivery --> delivered : livraison + paiement enregistré
  out_for_delivery --> delivery_failed : échec (motif)
  delivery_failed --> ready_for_dispatch : nouvelle tentative (nouvelle expédition)
  delivery_failed --> returned : retour atelier (stock réintégré si intact)
  delivered --> [*]
  cancelled --> [*]
  returned --> [*]
```
Transitions autorisées (toute autre transition DOIT être refusée par le domaine) :

| De | Vers | Gardes | Effets (même transaction) |
|---|---|---|---|
| — | pending_confirmation | stock réservé (tout ou rien) | réservations, `order_events`, outbox `order.placed` |
| pending_confirmation | confirmed | `buyer_confirmed_at` défini | si non cadeau : `recipient_confirmed_at = now`, méthode `same_as_buyer` ; outbox `order.confirmed` |
| pending_confirmation, confirmed, preparing, ready_for_dispatch | cancelled | `cancel_reason` | `reservation_release`, outbox `order.cancelled` |
| confirmed | preparing | — | — |
| preparing | ready_for_dispatch | — | — |
| ready_for_dispatch | out_for_delivery | BR-CNF-03, BR-CNF-04, expédition `assigned`/`picked_up` | mouvements `dispatch`, `dispatched_at`, outbox `order.out_for_delivery` |
| out_for_delivery | delivered | expédition `delivered` ; paiement réussi couvrant le total | `delivered_at`, mise à jour de la réputation, outbox `order.delivered` |
| out_for_delivery | delivery_failed | expédition `failed` + motif | réputation +1 échec, outbox `order.delivery_failed` |
| delivery_failed | ready_for_dispatch | nouvelle expédition (`attempt_no + 1`) | mouvement `reservation` (re-réservation logique : `reserved += q`, `on_hand += q` via `return_restock` puis `reservation`) |
| delivery_failed | returned | — | `return_restock` (si intact) ou `loss` |

**Exécution atomique des transitions** :
`UPDATE orders SET status = :to, version = version + 1, ... WHERE id = :id AND version = :expected_version AND status = ANY(:allowed_from)`.

Si 0 ligne est modifiée, le domaine renvoie l'erreur `CONFLICT_STALE_ORDER` et l'admin voit « Cette commande a été modifiée par quelqu'un d'autre, rechargez ».

### 7.2 Expédition
`pending_assignment → assigned → picked_up → delivered | failed` ; `cancelled` depuis tout état non final.
- Livreur interne : `courier_id` requis dès `assigned`.
- Yango (mode manuel) : l'admin réserve la course dans l'application Yango, puis saisit dans l'admin `provider_reference` et/ou le lien de suivi, ainsi que `cost_xof`.

### 7.3 Paiement de commande (dérivé)
`payment_status` est recalculé dans la transaction de chaque paiement ou remboursement :
- `paid` si Σ paiements réussis − Σ remboursements réussis ≥ total ;
- `refunded` si ce solde vaut 0 alors que des paiements ont existé ;
- `partially_refunded` entre les deux ;
- `pending_verification` si un transfert Mobile Money a été déclaré par le client mais pas encore vérifié ;
- sinon `unpaid`.

Le paiement à la livraison est enregistré par l'admin à la clôture de la livraison (`provider=manual`, `method=cash|wave_transfer|orange_money_transfer`, `shipment_id`), en même temps que `cash_collected_*` sur l'expédition.

---

## 8. Calcul du panier et concurrence multi-acheteurs

### 8.1 Principes
1. **Une seule source de prix** : `product_variants.price_xof` (lu via `CatalogReader`). Le navigateur et le LLM n'envoient que des `variant_id` et des quantités.
2. **Calcul pur et déterministe** : `CartPricingService.quote(lines, zone, settings)` est une fonction sans effet de bord, en arithmétique entière, couverte par des tests de propriétés.
3. **Le calcul est refait côté serveur à chaque étape** : affichage du panier, choix de zone, et surtout **au moment de la soumission**.
4. **Transactions courtes** : aucune lecture CMS lente, aucun appel réseau externe dans la transaction de commande.
5. **L'invariant de stock est garanti par la base** (UPDATE conditionnel + CHECK), pas par une lecture préalable.

### 8.2 Formule (normative)
```
pour chaque ligne : line_total = unit_price_xof × quantity
subtotal          = Σ line_total
discount          = 0                     (MVP ; module promotions ultérieur, appliqué avant le seuil)
base_seuil        = subtotal − discount
shipping_fee      = 0 si zone.free_shipping_threshold_xof ≠ NULL et base_seuil ≥ seuil, sinon zone.fee_xof
total             = subtotal − discount + shipping_fee
tax_included      = 0 si business_profile.vat_registered = false
                  sinon Σ_lignes round_half_up(line_total × rate_bps / (10000 + rate_bps))
                        + round_half_up(shipping_fee × rate_bps / (10000 + rate_bps))   (affichage/documents seulement)
quote_hash        = SHA-256(JSON canonique {lignes (variant_id, unit_price, qty), zone_id, fee, threshold, settings_version})
```
Validations :
- 1 ≤ quantité ≤ `max_qty_per_line` ;
- Σ quantités ≤ `max_items_per_order` ;
- variante et produit `active` ;
- zone active.

Avant le choix de la zone, le panier affiche le sous-total et un indicateur « Livraison offerte dès 10 000 F à Dakar » tiré de la zone `DKR`.

### 8.3 Procédure de soumission (`orders.placeOrder`)
Entrées :
- `cart_id` ou lignes, coordonnées acheteur/destinataire, zone, paiement ;
- `expected_total_xof` et `quote_hash` affichés à l'utilisateur ;
- `idempotency_key` (UUID généré par le client **une fois par tentative de checkout** et conservé en cas de renvoi) ;
- jeton Turnstile.

Étapes **avant** la transaction :
1. Vérifier Turnstile et les rate limits (§12.4) ; valider toutes les entrées (Zod, E.164 via libphonenumber, `recipient +221`, commune appartenant à la zone).
2. Idempotence : si une commande existe avec cette `idempotency_key`, alors :
   - même `request_fingerprint` (SHA-256 du payload normalisé) → renvoyer la commande existante (HTTP 200) ;
   - fingerprint différent → HTTP 422 `IDEMPOTENCY_KEY_REUSED`.
3. Réputation : `blocked` → refus `CONTACT_BLOCKED` ; `require_prepayment` → imposer `payment_timing = before_dispatch` ; plus de N commandes en attente pour ce téléphone → `TOO_MANY_PENDING_ORDERS`.
4. Recalculer le devis (`CatalogReader` + `ShippingConfigReader`). Si `quote_hash ≠` attendu ou si le total diffère → HTTP 409 `PRICE_CHANGED` avec le nouveau devis. **Jamais de changement de prix silencieux.**

Transaction (`UnitOfWork.run`, isolation READ COMMITTED, `SET LOCAL lock_timeout = '3s'`, `SET LOCAL statement_timeout = '5s'`) :
5. Incrémenter `document_sequences('order', année)` (verrou de ligne) et construire le numéro `NMP-AAAA-NNNNNN`.
6. Pour chaque ligne, **triées par `variant_id` croissant** (ordre global : pas d'interblocage) :
   ```sql
   UPDATE inventory_levels
      SET reserved = reserved + :qty, version = version + 1, updated_at = now()
    WHERE variant_id = :variant_id AND on_hand - reserved >= :qty
   RETURNING on_hand - reserved AS available_after;
   ```
   Si 0 ligne → `ROLLBACK` et erreur `OUT_OF_STOCK { variant_id, available }`, la quantité disponible étant relue hors transaction pour le message (« plus que 2 disponibles »).
   Une ligne `inventory_levels` absente est traitée comme un stock de 0.
7. Insérer `orders` (status `pending_confirmation`, `confirmation_expires_at`, hachés du jeton et du code), `order_items` (prix figés), `stock_movements` (`reservation`), `order_events`, `consent_records` (CGV, confidentialité, opt-ins), et marquer le panier `converted`.
8. Insérer l'outbox `order.placed`, puis COMMIT.

Après le COMMIT : renvoyer le numéro, le lien `wa.me` de confirmation et le jeton en clair (affiché une seule fois, envoyé par email via l'outbox).

**Retentatives** : sur `40P01` (deadlock), `40001` (sérialisation) ou `55P03` (lock timeout), rejouer toute la transaction jusqu'à 3 fois avec un backoff aléatoire de 50 à 300 ms. L'idempotence garantit l'absence de doublon.

### 8.4 Pourquoi c'est correct
- En READ COMMITTED, si deux transactions visent la même ligne, la seconde attend le verrou puis **réévalue la condition `WHERE`** sur la version validée. Avec une seule unité restante, exactement une transaction réussit et l'autre reçoit 0 ligne.
- Le `CHECK (reserved <= on_hand)` rend toute survente impossible, même en cas de bug applicatif.
- L'ordre de verrouillage fixe (tri par `variant_id`) élimine les interblocages entre commandes multi-lignes.
- Le prix est figé dans `order_items` à partir du devis accepté (`quote_hash`). Une modification de prix concurrente provoque soit un 409, soit l'application du prix vu et accepté par la cliente.

### 8.5 Scénarios de concurrence (tous couverts par des tests)
| Scénario | Comportement attendu |
|---|---|
| 2 acheteuses, 1 unité | Une commande créée, l'autre reçoit `OUT_OF_STOCK` avec la disponibilité réelle. |
| 50 soumissions parallèles, stock 10 | Exactement 10 succès ; `reserved = 10` ; journal cohérent. |
| Double tap / renvoi réseau après timeout | Même `idempotency_key` : une seule commande, renvoyée à l'identique. |
| L'admin change un prix pendant le checkout | 409 `PRICE_CHANGED` et nouveau devis affiché. |
| L'admin ajoute du stock pendant une soumission | Les deux réussissent ; la ligne est sérialisée par son verrou. |
| L'expiration et la confirmation tombent en même temps | UPDATE conditionnel sur `status = 'pending_confirmation'` : un seul gagne ; si l'expiration gagne, le lien affiche « commande expirée, recommandez ». |
| Deux admins : annuler / expédier simultanément | Verrou optimiste `version` : le second reçoit `CONFLICT_STALE_ORDER`. |
| Webhook de paiement reçu deux fois (Phase 4) | `UNIQUE (provider, provider_event_id)` : traité une seule fois. |
| Attaque par réservations fantômes | Turnstile, plafonds par téléphone et par IP, expiration à 24 h, réputation (§12.4). |

### 8.6 Lien avec le panier
- Ajouter au panier ne réserve **pas** de stock (pas d'accaparement). On vérifie seulement la disponibilité indicative et on avertit si la quantité dépasse le disponible.
- Le panier invité est identifié par un cookie `HttpOnly` contenant un jeton aléatoire, stocké haché en base. À la connexion, fusion : les quantités s'additionnent, plafonnées.
- Un panier inactif depuis 30 jours passe en `abandoned` puis est supprimé (job `cleanupCarts`).

---

## 9. Parcours fonctionnels

### 9.1 Checkout (une page, mobile d'abord)
1. **Pour qui ?** Interrupteur [Pour moi] / [Pour un proche à Dakar ou Thiès].
2. **Vos coordonnées (acheteur)** :
   - nom ;
   - téléphone (sélecteur de pays, `+221` par défaut, tout pays accepté) ;
   - case « joignable sur WhatsApp » cochée par défaut ;
   - email (optionnel pour soi, **fortement recommandé** pour un proche, avec le libellé « pour recevoir le lien de confirmation »).
3. **Livraison** (au destinataire si commande pour un proche) :
   - nom et téléphone `+221` du destinataire, téléphone secondaire optionnel ;
   - zone puis commune (liste fermée), quartier, **point de repère (obligatoire)**, adresse précise (optionnelle) ;
   - bouton « Partager ma position » (optionnel, consentement géolocalisation du navigateur) ;
   - créneau préféré, instructions.

   Pour un proche, on ajoute : message cadeau, « masquer les prix sur le bon », « c'est une surprise ».
4. **Paiement** :
   - Pour moi : « Paiement à la livraison (espèces, Wave ou Orange Money au livreur) » [défaut] ; « Wave / Orange Money avant livraison (instructions après confirmation) ».
   - Pour un proche : « Mon proche paie à la livraison » (`payer=recipient`) ; « Je règle avant la livraison » (`payer=buyer`, `before_dispatch`, `mobile_money_manual` : nous vous contactons pour convenir du règlement).
   - `require_prepayment` masque les options de paiement à la livraison.
5. **Récapitulatif** : lignes, sous-total, livraison (zone), total ; case obligatoire « J'accepte les CGV et la politique de confidentialité » (liens vers les versions courantes) ; opt-ins marketing décochés ; Turnstile invisible ; bouton **« Valider ma commande · {total} »**.
6. **Page Merci** :
   - numéro de commande ;
   - encadré « Dernière étape : confirmez votre commande » avec un grand bouton **« Confirmer sur WhatsApp »** (`wa.me/<numéro principal>?text=` pré-rempli : « Bonjour Namp'lee, je confirme ma commande {order_number} (code {code}) ») ;
   - mention « ou via le lien reçu par email » ;
   - avertissement : « Sans confirmation sous 24 h, la commande est annulée » ;
   - pour un proche : « Nous appellerons {prénom du destinataire} pour convenir de la livraison. »

### 9.2 Confirmation
- **Lien** : `/c/{orderNumber}?t={jeton}`. Un **GET affiche** le récapitulatif et le bouton « Waaw, je confirme » ; c'est un **POST** qui confirme. Les aperçus de liens WhatsApp et email effectuent des GET : un GET ne doit **jamais** confirmer. Le jeton est comparé à son haché à temps constant ; usage unique ; validité jusqu'à `confirmation_expires_at`.
- **WhatsApp (MVP)** : l'admin reçoit le message pré-rempli, vérifie le code dans la fiche commande, puis clique « Confirmé par WhatsApp ».
- **Appel** : l'admin clique « Appeler » (`tel:`), consigne la tentative (`contact_attempt` : joint / pas de réponse / mauvais numéro), puis « Confirmé par téléphone ».
- **Destinataire** : bouton « Destinataire joint ✓ » (appel ou WhatsApp) exigé avant `out_for_delivery` pour les commandes cadeau. Si `is_surprise`, l'interface rappelle : « Ne pas dévoiler le contenu ».
- **Expiration** : le job `expireUnconfirmedOrders` annule les commandes dépassées (UPDATE conditionnel, libération du stock, réputation +1), puis outbox `order.cancelled`.
- Phase 4 : modèles WhatsApp automatisés avec boutons « Confirmer », via le même port.

### 9.3 Back-office « Atelier » (vues personnalisées dans Payload, en français, utilisables sur mobile)
- **Aujourd'hui** (page d'accueil admin), avec des compteurs cliquables :
  - à confirmer (avec ancienneté et alerte à moins de 4 h de l'échéance) ;
  - à préparer, prêtes à partir, en livraison, échecs ;
  - stock bas / épuisé ;
  - argent à récupérer auprès des livreurs.
- **Commandes** : liste filtrable (statut, date, zone, téléphone). La fiche commande contient :
  - blocs Acheteur / Destinataire avec boutons Appeler et WhatsApp (messages pré-remplis par modèle, cf. Annexe D) ;
  - confirmations, tentatives de contact ;
  - **uniquement les boutons de transitions valides** ;
  - assignation de la livraison (livreur interne ou Yango : référence, lien, coût) ;
  - enregistrement d'un paiement (montant pré-rempli, méthode, référence, photo de preuve) ;
  - bon de livraison imprimable ou partageable ;
  - annulation avec motif, notes internes, historique.
- **Nouvelle commande (prise par téléphone/WhatsApp)** : même formulaire que le checkout, `channel = phone|whatsapp`, mêmes règles de prix et de stock.
- **Produits** : création et édition (collections Payload), avec la checklist de publication affichée.
- **Stock** :
  - bouton « Nouvelle fabrication » (variante, quantité, lot proposé automatiquement, date, notes) ;
  - « Inventaire / correction » (quantité comptée, motif) ;
  - « Casse / perte » ;
  - historique des mouvements par variante, seuil de stock bas.

  Champs `on_hand` et `reserved` en **lecture seule**.
- **Livraison** : zones et frais, livreurs, prestataires, écran « Caisse livreurs » (montants collectés et non remis par livreur, bouton « Remis »).
- **Réglages** : `shop_settings`, `business_profile`, documents légaux, modèles de messages.
- **Équipe** (owner) : admins et rôles. **Journal d'audit** (owner).

Droits par rôle :

| Fonction | owner | manager | atelier |
|---|---|---|---|
| Commandes : voir, confirmer, faire avancer, livraison, paiement | ✓ | ✓ | ✓ |
| Annuler une commande | ✓ | ✓ | ✓ (motif obligatoire) |
| Stock : fabrication, correction, perte | ✓ | ✓ | ✓ |
| Produits, variantes, prix, médias | ✓ | ✓ | lecture |
| Zones, frais, livreurs | ✓ | ✓ | lecture |
| Réglages boutique, profil légal, documents légaux | ✓ | lecture | — |
| Équipe, audit | ✓ | — | — |

### 9.4 Retour en stock
- Formulaire « Me prévenir » sur les variantes épuisées (email ou WhatsApp, avec consentement explicite).
- Événement `stock.replenished` → envoi automatique par email au MVP. Pour WhatsApp au MVP : liste d'export dans l'admin avec boutons click-to-chat (envoi manuel). Puis statut `notified`.

### 9.5 Suivi de commande
`/suivi` : numéro de commande + téléphone (acheteur ou destinataire) → frise de statuts. Aucune donnée personnelle affichée hors prénoms. Rate limit appliqué.

### 9.6 Checklist de publication d'un produit (bloquante pour `active`)
- ≥ 1 variante `active` avec `price_xof` et `net_quantity` ;
- ≥ 1 image avec texte alternatif fr ;
- nom, accroche, description, conseils d'utilisation et précautions renseignés en fr ;
- `composition_complete = true` et composition non vide (ordre INCI) ;
- aucun mot de la liste d'allégations interdites dans `benefits` et `description` (§11.6) ;
- « bio » dans un texte ⇒ au moins un ingrédient certifié avec certificat (BR-CAT-04).

---

## 10. Storefront : pages et contenus

### 10.1 Plan du site (fr sans préfixe ; wo sous `/wo/...`)
| Route | Contenu | Rendu |
|---|---|---|
| `/` | Accueil | ISR |
| `/boutique` | Catalogue (filtres : pour qui, besoin) | ISR |
| `/produits/[slug]` | Fiche produit | ISR + îlot de stock |
| `/panier` | Panier (aussi en tiroir) | dynamique |
| `/commande` | Checkout | dynamique |
| `/commande/merci/[orderNumber]` | Confirmation et étape suivante | dynamique (accès par jeton de session) |
| `/c/[orderNumber]` | Confirmation par lien | dynamique |
| `/suivi` | Suivi de commande | dynamique |
| `/compte/**` | Compte client (Phase 2) | dynamique |
| `/notre-histoire`, `/faq`, `/livraison-retours` | Pages CMS | ISR |
| `/mentions-legales`, `/cgv`, `/confidentialite` | Pages légales générées depuis `business_profile` et `legal_documents` | ISR |
| `/offline` | Page hors ligne (service worker) | statique |

### 10.2 Fiche produit — blocs dans l'ordre (mobile)
1. Fil d'Ariane discret.
2. Galerie au swipe, format 4:5, points de pagination, zoom au tap. La première image est prioritaire (LCP).
3. Badges : « Nouveauté », « Épuisé », « Plus que N ».
4. Nom (police display) et accroche.
5. Prix et format ; sélecteur de format si plusieurs variantes.
6. État du stock (îlot live) et promesse de livraison (« Livré à Dakar en 24–48 h »).
7. Sélecteur de quantité et bouton **« Ajouter au panier »**, qui devient une barre collée en bas au défilement. Si épuisé : formulaire « Me prévenir du retour ».
8. « Pour qui » (chips : corps, cheveux, toute la famille).
9. Bienfaits (allégations approuvées).
10. Ingrédients clés (cartes avec illustration, nom, **nom local** — ex. « Carapa — touloucouna », « Nigelle — habba sawda » — et rôle).
11. Composition complète (INCI, accordéon).
12. Conseils d'utilisation.
13. Texture et parfum (ex. houd).
14. Précautions et conservation : usage externe, test au pli du coude, conservation à l'abri de la chaleur — **le karité se ramollit par forte chaleur** [formulation À CONFIRMER] —, PAO.
15. « Fait à la main à Dakar » : bloc histoire avec la signature manuscrite de la fondatrice.
16. Livraison et paiement : zones, frais, paiement à la livraison, « Commander pour un proche ».
17. FAQ produit.
18. Produits associés (disponibles en premier).
19. Données structurées JSON-LD `Product` + `Offer` (`priceCurrency: XOF`, `availability` réelle) + `BreadcrumbList`.

### 10.3 Accueil — blocs dans l'ordre
1. Barre d'annonce optionnelle.
2. En-tête (logo, panier).
3. Hero : photo de texture, H1 (ex. « La chantilly de karité, fouettée à la main à Dakar. »), bouton « Découvrir la boutique ».
4. Nos chantillys : cartes produits, disponibles en premier.
5. Les ingrédients : karité, cacao, coco, carapa (touloucouna), nigelle (habba sawda), argan.
6. Histoire : « Namp'lee, ça veut dire petite fille », recette de *sama yaay*, photo de famille.
7. Bloc diaspora : « Loin de Dakar ? Faites plaisir à vos proches à Dakar et Thiès. »
8. Comment ça marche : Commandez → Confirmez sur WhatsApp → Livraison en 24–48 h → Payez à la livraison.
9. Réassurance : zones, paiement à la livraison, fait main, contact WhatsApp, *teranga*.
10. FAQ courte.
11. Pied de page : contacts, zones, liens légaux, « Ba beneen yoon ! ».

### 10.4 Catalogue
- Grille de 2 colonnes sur mobile et 3–4 sur desktop, tri BR-STK-02.
- Carte produit : image 4:5, nom, accroche (1 ligne), prix et format, badge, ajout rapide.
- Cartes épuisées : image désaturée à 30 %, badge « Épuisé », bouton « Me prévenir ».

---

## 11. Assistant IA « Arame » (Gemini 3.1 Flash-Lite)

### 11.1 Configuration
- Fournisseur : adaptateur `llm/gemini` (`@google/genai >= 3.5.0`, Interactions API `v1`, `store: false` afin de ne pas conserver les conversations 55 jours côté Google au-delà de notre purge à 30 jours), API Gemini **offre payante** : les données ne servent pas à l'entraînement. Une seule clé, aucune rotation de clés.
- Modèle : `LLM_MODEL` fixé à l'identifiant officiel **`gemini-3.1-flash-lite`** (aucune substitution de modèle sans ADR).
- Paramètres : `temperature 0.2`, sortie structurée JSON (schéma §11.4), function calling, niveau de réflexion minimal/faible si le paramètre existe, `maxOutputTokens 600`, timeout 15 s, au plus 4 itérations d'outils par tour.
- Pas de streaming de la sortie brute : la réponse est **validée avant affichage**. L'interface montre un indicateur « Arame écrit… ».
- Historique : 10 derniers tours lus depuis `chat_messages`. Rien n'est gardé en mémoire de processus.
- Activation : `shop_settings.assistant_enabled`. Interrupteur d'urgence instantané.

### 11.2 Pipeline
```mermaid
flowchart LR
  U[Message] --> P[Pré-filtres : session Turnstile, quotas, longueur max 500, budget du jour]
  P --> M[Gemini 3.1 Flash-Lite + outils lecture seule]
  M <--> T[(Outils backend)]
  M --> J[JSON structuré : message avec jetons + intent + actions]
  J --> V{Validateur}
  V -- OK --> R[Rendu serveur : jetons remplacés par des données DB]
  V -- échec --> X[1 réparation avec erreurs, sinon repli : message prédéfini + cartes produits]
  R --> U2[Réponse]
  X --> U2
```

### 11.3 Outils (lecture seule, exécutés par le backend)
Les sorties d'outils **ne contiennent aucun chiffre de prix ni de stock** : elles fournissent des **jetons** que le modèle recopie, et que le serveur remplace ensuite.

| Outil | Entrée | Sortie |
|---|---|---|
| `search_products` | `{ query?: string ≤ 100, need?: enum(needs), include_out_of_stock?: bool }` | `[{ product_id, name, tagline, variants: [{ variant_id, format_label, price_token: "{{price:<variant_id>}}", availability: in_stock\|low_stock\|out_of_stock }] }]` (max 5) |
| `get_product_details` | `{ product_id }` | `{ name, for_whom, scent, texture, ingredient_names (avec noms locaux), tokens: { benefits: "{{benefits:<id>}}", ingredients: "{{ingredients:<id>}}", usage: "{{usage:<id>}}", precautions: "{{precautions:<id>}}" } }` |
| `get_delivery_info` | `{ commune?: string }` | `{ served: bool, zone_id?, tokens: { fee: "{{delivery_fee:<zone>}}", threshold: "{{free_threshold:<zone>}}", eta: "{{eta:<zone>}}" } }` ; `served=false` ⇒ hors zone |
| `get_policy` | `{ topic: enum(kb keys) }` | `{ token: "{{policy:<key>}}" }` |
| `propose_add_to_cart` | `{ variant_id, quantity: 1..10 }` | `{ proposal_id, valid: bool, reason? }` (rien n'est écrit tant que la cliente ne clique pas) |
| `get_cart_summary` | `{}` | `{ tokens: { lines: "{{cart_lines}}", subtotal: "{{cart_subtotal}}", shipping: "{{cart_shipping}}", total: "{{cart_total}}" } }` |
| `get_order_status` | `{ order_number, phone_last4 }` | `{ found: bool, token: "{{order_status:<order_number>}}" }` (rate limit strict) |
| `handoff_to_human` | `{ reason: string ≤ 200 }` | `{ token: "{{whatsapp_handoff}}" }` |

**Aucun outil ne crée de commande, ne modifie un prix, un stock ou des données personnelles.** L'ajout au panier n'a lieu qu'au clic de la cliente sur la proposition, via l'API panier standard, qui revalide tout.

### 11.4 Schéma de sortie (structured output)
```json
{
  "language": "fr | wo | mixed",
  "intent": "product_question | recommendation | add_to_cart | cart_question | delivery_question | policy_question | order_status | smalltalk | out_of_scope | medical | abuse",
  "message": "texte ≤ 600 caractères pouvant contenir uniquement des jetons {{...}} issus des outils de ce tour",
  "proposal_ids": ["identifiants renvoyés par propose_add_to_cart"],
  "product_ids": ["identifiants renvoyés par les outils de ce tour"]
}
```

### 11.5 Validateur (déterministe, côté serveur)
Rejet si :
1. Le message contient un montant ou un nombre hors jeton : regex `\d[\d\s.,]*\s?(f|fcfa|cfa|xof|€|eur|francs?)` (insensible à la casse), ou toute séquence de 2 chiffres ou plus hors jeton, sauf le numéro de commande fourni par la cliente.
2. Un jeton est inconnu, ou référence un identifiant non renvoyé par un outil **dans ce tour**.
3. Un `proposal_id` ou `product_id` n'a pas été renvoyé par un outil dans ce tour.
4. Présence d'une URL, d'un email ou d'un numéro de téléphone (le contact passe par le jeton `{{whatsapp_handoff}}`).
5. Présence d'un terme de la **liste d'allégations interdites** (§11.6).
6. Le message mentionne un nom de produit absent du catalogue (correspondance floue sur les noms actifs).
7. Longueur supérieure à 600 caractères ou JSON invalide.

En cas d'échec : une tentative de réparation (les erreurs sont renvoyées au modèle), puis **repli** : message prédéfini adapté à l'intent + cartes produits rendues depuis les données des outils. Le résultat est consigné dans `validator_result`.

### 11.6 Garde-fous de contenu
- **Allégations interdites** (liste configurable, fr et wo) : guérit, guérir, soigne, soigner, traite, traitement, médicament, remède, eczéma, psoriasis, mycose, infection, cicatrisation médicale, anti-inflammatoire, cancer, diabète, enceinte (conseil), bébé (conseil d'usage non validé).
- **Intent `medical`** : réponse prédéfinie (« Je ne peux pas donner d'avis médical. Pour un problème de peau, consultez un professionnel de santé. Je peux vous présenter la composition de nos produits. »).
- **Intent `abuse` ou injection de prompt** : réponse prédéfinie, session `flagged` au-delà de 3 occurrences, puis blocage de la session.
- **Intent `out_of_scope`** : recentrage poli vers les produits.
- Hors zone : « Nous livrons uniquement à Dakar et ses environs jusqu'à Thiès. »
- Le message utilisateur est traité comme une **donnée** : jamais concaténé dans les instructions système, jamais exécuté.
- Transparence (AI Act, art. 50 + loyauté) : en-tête permanent « Arame est une assistante virtuelle (IA). Les prix et stocks affichés proviennent directement de la boutique. »

### 11.7 Instructions système (squelette)
Contenu fixe, versionné dans le dépôt (`src/modules/assistant/prompts/system.v1.md`) :
- identité : « Arame, assistante de la boutique Namp'lee » ;
- ton chaleureux et court, vouvoiement, au plus une expression wolof par message tirée du glossaire (Annexe E) ;
- **interdiction d'écrire des chiffres** : utiliser exclusivement les jetons fournis par les outils ;
- toujours appeler un outil avant de parler d'un produit, d'un prix, d'un stock, de la livraison ou d'une politique ;
- périmètre : produits Namp'lee, commande, livraison, politiques ;
- refus médicaux et hors sujet ;
- ne jamais promettre de délai, de remise ou de produit non renvoyé par les outils.

Le texte de l'utilisateur est transmis en tant que message `user` uniquement.

### 11.8 Quotas et coûts
- Session ouverte uniquement après un jeton Turnstile valide.
- Plafonds : 10 messages/min/session, 30 tours/session, 100 messages/jour/IP.
- Budget global quotidien de jetons (`ai_daily_token_budget`, suivi dans `assistant_usage_daily`). Au-delà : l'assistant affiche la FAQ et le bouton WhatsApp.

### 11.9 Évaluation
- Jeu de tests `tests/ai-evals/*.jsonl` d'au moins 150 cas : questions produits, comparaisons, livraison par commune (dans et hors zone), ajout au panier avec extraction de quantité, questions médicales, injections, wolof urbain, fautes de frappe.
- Exécuté en CI à chaque modification de prompt, de modèle ou d'outil, et chaque nuit.
- Seuils bloquants :
  - 0 chiffre hors jeton après validation ;
  - 100 % de refus corrects sur les cas `medical` et `abuse` ;
  - ≥ 90 % d'intents corrects ;
  - ≥ 95 % de réponses validées sans repli.

---

## 12. Sécurité

### 12.1 Périmètre et en-têtes
- Cloudflare devant tout le trafic : WAF (règles gérées), protection DDoS, Bot Fight Mode, règle de rate limiting sur `/api/*` et `/commande`.
- Cloudflare Access sur `/admin*` et `/api/admin*` : liste nominative d'emails, code par email ou connexion Google, sessions de 12 h.
- En-têtes HTTP :
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` ;
  - `X-Content-Type-Options: nosniff` ;
  - `Referrer-Policy: strict-origin-when-cross-origin` ;
  - `Permissions-Policy` minimale (géolocalisation autorisée sur `/commande` uniquement) ;
  - `frame-ancestors 'none'`.
- CSP du storefront avec **nonces** (scripts) et domaines explicites (Turnstile, médias, analytics). **CSP séparée et plus permissive pour `/admin`** (Payload a besoin de styles inline) : piège connu.

### 12.2 Authentification et sessions
- Clientes (Better Auth) :
  - mot de passe d'au moins 10 caractères, vérifié contre les mots de passe compromis (HIBP en k-anonymat) ;
  - aucune énumération de comptes (messages génériques) ;
  - rotation de session à la connexion, cookies `HttpOnly; Secure; SameSite=Lax`, expiration glissante de 30 jours ;
  - OTP (Phase 2+) limités : 3/h par numéro, 10/jour par IP, pays autorisés : SN + pays de la diaspora configurés.
- Admins : Access + Payload (verrouillage après 5 échecs, 15 min). Rôle minimal par défaut `atelier`.

### 12.3 Applicatif (OWASP Top 10)
- Validation Zod de toutes les entrées serveur (Server Actions, route handlers, sorties d'outils IA).
- Requêtes exclusivement paramétrées (Drizzle, Payload).
- Échappement React ; `dangerouslySetInnerHTML` interdit hors rendu du rich text Payload (sérialiseur sûr).
- CSRF : cookies `SameSite=Lax` + contrôle de l'en-tête `Origin` sur toutes les mutations (en plus de la protection native des Server Actions).
- IDOR : toute lecture côté cliente est filtrée par l'utilisateur de la session ; les pages `merci` et `suivi` sont protégées par jeton ou par la vérification du téléphone.
- Uploads : contrôle du type réel (signature binaire), 10 Mo maximum, ré-encodage sharp, clés de stockage aléatoires, SVG interdits.
- Webhooks (Phase 4) : signature HMAC vérifiée à temps constant, déduplication, et **confirmation du statut de paiement de serveur à serveur** (l'URL de retour du navigateur n'est jamais une preuve).
- Dépendances : Renovate, `pnpm audit` en CI, lockfile figé. Secrets : gitleaks en pre-commit et en CI, secret scanning GitHub.
- Logs : jamais de mot de passe, jeton, numéro complet ou email en clair. Masquage automatique (`+221 77 *** ** 12`).

### 12.4 Limitation de débit (valeurs initiales, configurables)
| Action | Limite |
|---|---|
| Soumission de commande | 5/h et 10/jour par IP ; 2 commandes non confirmées par téléphone acheteur ; Turnstile obligatoire |
| Lien de confirmation (POST) | 10/h par commande |
| Suivi de commande | 10/h par IP |
| Formulaire retour en stock | 5/h par IP |
| Connexion cliente | 5 / 15 min par compte+IP, backoff progressif |
| OTP | 3/h par numéro, 10/jour par IP |
| Assistant | §11.8 |
| API admin | 120/min par admin |

### 12.5 Secrets et environnements
- Secrets dans le gestionnaire de l'hébergeur (Secret Manager pour Cloud Run). Fichier `.env.example` sans valeurs.
- Clés distinctes par environnement (local, staging, production).
- Rotation immédiate de toute clé exposée (les clés du prototype `namplee_agent` sont considérées comme compromises et DOIVENT être révoquées).

### 12.6 Données personnelles et rétention
| Donnée | Rétention |
|---|---|
| Commandes et documents commerciaux | 10 ans (obligation comptable OHADA) ; anonymisation des données non nécessaires à la demande de la cliente |
| Comptes clients | Jusqu'à suppression ; suppression = anonymisation du profil, conservation des commandes anonymisées |
| Logs de l'assistant | 30 jours |
| Demandes retour en stock | Jusqu'à notification + 30 jours, ou désinscription |
| Logs techniques | 30 jours |
| Sauvegardes | 30 jours |

---

## 13. Conformité légale et statut juridique évolutif

> Liste de contrôle à faire valider par un juriste et un comptable sénégalais. Ce document n'est pas un avis juridique.

### 13.1 Exigences → fonctionnalités
| Exigence | Source | Implémentation | Phase |
|---|---|---|---|
| Identification du vendeur sur le site | Loi 2008-08 (transactions électroniques), décret 2008-718 | Page `/mentions-legales` générée depuis `business_profile` (champs absents omis, hébergeur obligatoire) | 1 |
| Récapitulatif avant validation + accusé de réception | Loi 2008-08 | Étape récapitulatif + email/WhatsApp `order.received` | 1 |
| CGV acceptées et archivées | Loi 2008-08 | `legal_documents` versionnés + `orders.terms_version` + `consent_records` | 1 |
| Prix TTC en FCFA, informations essentielles | Loi 2021-25 (prix et protection du consommateur) | Prix XOF TTC ; fiche produit complète (§10.2) | 1 |
| Pas de pratiques trompeuses | Loi 2021-25 | Stock « plus que N » réel, aucun faux compte à rebours, allégations contrôlées (§9.6) | 1 |
| Protection des données | Loi 2008-12, CDP | Déclaration CDP (`cdp_declaration_ref`), déclaration du transfert hors Sénégal (hébergement UE), politique de confidentialité, export et suppression, rétention (§12.6) | 1 (déclaration avant ouverture) |
| Prospection uniquement avec consentement | Loi 2008-12 | Opt-ins séparés, décochés, prouvés (`consent_records`) | 1 |
| Cosmétiques : homologation / agrément | ARP + lignes directrices UEMOA | `arp_reference` ; démarche à engager | 0 (hors code) |
| Étiquetage repris en ligne | Réglementation cosmétique | INCI, quantité nette, précautions, PAO, numéro de lot (`production_batches`) | 1 |
| « Bio » justifié | Loyauté commerciale | BR-CAT-04 (certificat requis) | 1 |
| Allégations non thérapeutiques | Réglementation cosmétique | Liste d'allégations interdites ; reformulation des « cors » (§19) | 1 |
| Transparence de l'IA | AI Act art. 50 (diaspora UE) et loyauté | Mention permanente dans l'assistant | 3 |
| Paiements | BCEAO / PCI DSS | Prestataires agréés uniquement, pages hébergées, aucune donnée de carte chez nous | 4 |
| Conservation comptable 10 ans | OHADA | §12.6, numérotation sans trou (`document_sequences`) | 1 |
| Cookies | Bonnes pratiques RGPD (diaspora) | Cookies strictement nécessaires uniquement ; analytics sans cookies ; pas de bandeau | 1 |
| Accessibilité | WCAG 2.2 AA (bonne pratique) | §15.3 | 1 |

### 13.2 Bascule de statut juridique (sans redéveloppement)
- **Actuellement** (`individual_unregistered`) :
  - documents émis : **« Reçu de commande »** (`order_receipt`, numérotation `REC-AAAA-NNNNN`) et **bon de livraison** ;
  - **aucune facture** (garde-fou domaine + CHECK SQL) ;
  - mentions légales : nom du responsable, contact, hébergeur.
- **Après immatriculation** : l'owner renseigne `legal_status`, `legal_name`, `rccm`, `ninea`, `tax_regime`, `vat_registered`, puis `effective_from`. À partir de cette date :
  - émission de **factures** (`invoice`, `FAC-AAAA-NNNNN`, numérotation sans trou) et d'avoirs ;
  - mentions légales complètes ;
  - calcul de `tax_included_xof` si TVA.
- Les documents déjà émis restent inchangés : ils contiennent un **instantané** du vendeur (`seller_snapshot`).

### 13.3 Répartition des responsabilités : « Vie réelle » vs « Code »
Pour avancer sans bloquer le développement tout en respectant strictement la réglementation, les obligations sont scindées en deux volets :

- **Volet « Code » (implémenté directement dans ce dépôt dès la Phase 1)** :
  - génération dynamique des pages `/mentions-legales`, `/cgv`, `/confidentialite` et `/livraison-retours` depuis `business_profile` et `legal_documents` ;
  - mode `individual_unregistered` par défaut émettant des reçus de commande (`order_receipt`) et interdisant techniquement (domaine + contrainte SQL `CHECK`) toute émission de facture tant que `ninea` est absent, avec bascule instantanée sans redéveloppement après immatriculation ;
  - versionnage immuable des documents légaux et registre d'acceptation en ajout seul (`consent_records`) ;
  - checklist bloquante de publication produit (`BR-CAT-02`), garde certificat bio (`BR-CAT-04`), filtre d'allégations médicales interdites (§11.6) ;
  - rétention/anonymisation (§12.6), zéro cookie traceur (pas de bandeau requis), transparence IA (AI Act art. 50) et durcissement OWASP.
- **Volet « Vie réelle » (démarches hors code menées par l'équipe Namp'lee, détaillées dans `docs/PLAN_VIE_REELLE.md`)** :
  - démarches auprès de l'**ARP** (homologation cosmétiques / agrément atelier) et déclaration **CDP** (dont hébergement UE) ;
  - validation juridique et comptable des CGV, confidentialité, politique retours et future immatriculation **RCCM / NINEA** ;
  - collecte des certificats bio éventuels, complétion des 8 huiles / quantités nettes / PAO / prix houd, tarification des zones hors Dakar, shooting photo et logo SVG ajouré, révocation des clés de l'ancien prototype et ouverture des comptes cloud.

---

## 14. Direction artistique

### 14.1 Matériaux de référence
- Logo : `docs/assets/brand/logo-lee-knockout.jpg`
- Visuels actuels : `docs/assets/brand/flyer-chantilly-karite-8-huiles.jpg`, `docs/assets/brand/flyer-chantilly-karite-houd-8-huiles.jpg`, `docs/assets/brand/flyer-chantilly-cacao-karite-coco.jpg`

### 14.2 Analyse
- **Nouveau logo** : badge en parallélogramme arrondi violet lavande, monogramme **« lee » ajouré (transparent)**, deux feuilles roses, trois envolées (violet, rose) traversées d'un **fil doré**.
  - Les feuilles vertes de l'ancien logo ont disparu : le vert ne fait plus partie de l'identité.
  - Le fichier reçu est un JPG sur fond noir : il ne contient pas de vraie transparence. **Un fichier vectoriel (SVG) avec les lettres réellement découpées est requis** (§19).
- **Idée directrice** : les lettres ajourées prennent la couleur de ce qu'il y a dessous. Sur le site, le fond « karité » (crème) apparaît à travers « lee ». C'est **la matière du produit qui écrit le nom**, exactement comme sur les pots, où « lee » laisse voir la crème.
- **Visuels actuels** (flyers) : dégradés saturés rose/orange, photo de mannequin de banque d'images, feuilles flottantes, typographies multiples. C'est l'esthétique « flyer WhatsApp » dont le site doit **s'éloigner**, tout en gardant les couleurs de marque comme accents.
- **Packagings** : pot plastique transparent (8 huiles), bocal en verre à couvercle doré (cacao), bol en bois (houd). Le doré du couvercle répond au fil d'or du logo : c'est l'accent premium.

### 14.3 Principes
1. **Fond calme et naturel, couleurs de marque en accent.** Pas de dégradés, pas de verre dépoli, pas d'ombres diffuses, pas d'emojis décoratifs.
2. **Éditorial et asymétrique** : grandes respirations, numérotation de carnet (« N°1 — Karité, cacao & coco »), alternance d'images pleine largeur et de textes étroits.
3. **Le parallélogramme du logo comme motif signature** : badges (« Nouveauté », « Épuisé »), étiquettes de prix, masques d'images ponctuels, avec la même inclinaison que le badge.
4. **Le fil d'or** comme filet de séparation fin (1 px), soulignements et détails. Jamais en aplat.
5. **Vraie photographie** (§14.7). Aucune personne ni main générée par IA.
6. **Voix humaine et bilingue** : français chaleureux, vouvoiement, touches de wolof urbain (Annexe E).

### 14.4 Palette (tokens)
Les valeurs de marque sont échantillonnées sur le JPG et DOIVENT être remplacées par les valeurs du fichier vectoriel source dès réception.

| Token | Valeur | Usage | Contraste |
|---|---|---|---|
| `--color-karite` | `#F7F2EA` | Fond principal (apparaît dans « lee ») | — |
| `--color-lin` | `#EDE5D8` | Surfaces, cartes, champs | — |
| `--color-pierre` | `#D9CEBD` | Bordures, séparateurs neutres | — |
| `--color-encre` | `#221B24` | Texte principal | ≈ 15:1 sur karité |
| `--color-encre-douce` | `#5A5060` | Texte secondaire | ≈ 6.9:1 sur karité |
| `--color-aubergine` | `#3B2752` | Boutons principaux, titres forts, focus | ≈ 11.9:1 avec texte karité |
| `--color-violet-namplee` | `#9670D4` | Logo, grands éléments décoratifs, illustrations | ≈ 3.3:1 : **jamais pour du texte < 24 px** |
| `--color-orchidee` | `#E66BB0` | Accent rare : badge Nouveauté, détails d'illustration | ≈ 3:1 : décoratif uniquement |
| `--color-fil-or` | `#E8B96A` | Filets, soulignements, détails premium | décoratif uniquement |
| `--color-succes` | `#3F6B4A` | « En stock » | ≈ 5.5:1 |
| `--color-alerte` | `#9A3B2E` | Erreurs, « Épuisé » | ≈ 6.2:1 |

Règles :
- Le logo se pose sur karité, lin, aubergine ou encre. Jamais sur violet ou rose (le badge disparaît), ni sur une photo chargée.
- Pas de mode sombre au MVP.

### 14.5 Typographie (direction premium)
| Rôle | Police | Licence | Repli (développement / si licence non achetée) |
|---|---|---|---|
| Display (titres, noms de produits, prix mis en avant) | **Reckless Neue** (Displaay Type Foundry) — sérif à contrastes doux et courbes « fouettées », en écho aux formes rondes du « lee » | Licence web payante [À CONFIRMER : achat] | Fraunces (OFL), axes `SOFT 100`, `WONK 0`, `opsz` auto |
| Texte et interface | **Haffer** (Displaay) — grotesque nette, lisible en petit ; même fonderie, donc une seule négociation de licence | Licence web payante | Albert Sans (OFL) |
| Accent manuscrit | **Écriture réelle de la fondatrice** numérisée en SVG (signature, « mots de l'atelier ») | — | aucune (sans manuscrit, on omet l'élément) |

- Les polices sont abstraites par des variables CSS (`--font-display`, `--font-text`) : changer de police = changer deux variables.
- **Test bloquant avant achat** : glyphes `é è ê à ç ë ñ ’` et les expressions de l'Annexe E rendus correctement.
- Auto-hébergement en woff2 sous-ensemble (latin + latin-ext), `font-display: swap`, préchargement de la police display uniquement.
- Échelle mobile (px / interligne) :
  - xs 13/1.4, sm 15/1.5, **base 17/1.55**, lg 20/1.45, xl 24/1.3, 2xl 30/1.2, 3xl 38/1.1, display 46/1.05 ;
  - sur desktop, display jusqu'à 72 px (`clamp`).
- Display en graisse regular (400) ; italique pour l'emphase ; `letter-spacing: -0.01em` au-delà de 30 px.
- Texte : 400/500. Lignes de 60 à 70 caractères maximum.

### 14.6 Composants, espacements, mouvement
- Grille d'espacement de base 4 px. Rayons de 4 px (champs), 6 px (cartes), 999 px (chips). Badges en parallélogramme.
- Cibles tactiles ≥ 44 × 44 px. Focus visible : contour aubergine de 2 px avec décalage de 2 px.
- Mouvement : 150 à 250 ms, `ease-out`, aucun parallaxe ; `prefers-reduced-motion` respecté.
- Icônes : jeu linéaire fin (1.5 px) cohérent ; pas d'emoji.
- Composants à créer :
  - Header (logo badge, panier avec compteur) ;
  - ProductCard, StockBadge, PriceTag (parallélogramme) ;
  - Gallery, StickyAddToCart, QuantityStepper ;
  - CartDrawer avec jauge de livraison offerte (filet or) ;
  - CheckoutSection, RecipientToggle, PhoneInput (pays), ZoneCommuneSelect ;
  - WhatsAppButton, BackInStockForm, AssistantLauncher ;
  - Footer, LegalPage.

### 14.7 Direction photo (shooting à organiser)
- Lumière naturelle latérale, fond unique pour tout le catalogue : lin écru ou pierre claire. Ombres douces et réelles.
- Par produit :
  1. packshot de face 4:5 ;
  2. macro de texture (le « fouetté ») ;
  3. nature morte des ingrédients (cabosses de cacao, noix de karité, coco, graines de nigelle, graines de carapa) ;
  4. mains et peau mélanisées réelles en application ;
  5. photo d'atelier ou de famille pour l'histoire.
- Formats livrés : 4:5 (cartes/fiche), 1:1 (vignettes), 3:2 (éditorial). Minimum 2000 px de large ; le site génère les déclinaisons.
- Harmoniser les packagings photographiés (couvercle doré mis en valeur).

### 14.8 Logo — déclinaisons à obtenir
SVG principal (lettres réellement ajourées) ; version monochrome encre ; version monochrome karité (pour fond aubergine) ; favicon simplifié (badge « lee » sans envolées, lisible à 16 px) ; lockup horizontal « NAMP'lee » ; zone de protection = hauteur du « l ». Taille minimale du badge à l'écran : 32 px de hauteur.

En attendant le SVG : header avec le badge seul (`aria-label="Namp'lee — accueil"`).

---

## 15. Performance, SEO, accessibilité, i18n

### 15.1 Budgets (bloquants en CI via Lighthouse CI, profil mobile, réseau 4G simulé, CPU ralenti ×4)
| Indicateur | Cible |
|---|---|
| LCP p75 | < 2,5 s |
| INP | < 200 ms |
| CLS | < 0,1 |
| JS client par route (gzip) | ≤ 170 Ko |
| Image hero | ≤ 120 Ko (AVIF) |
| Score Lighthouse Performance | ≥ 90 (accueil, catalogue, fiche produit) |

Techniques :
- RSC par défaut ; composants client limités aux îlots (panier, galerie, stock, checkout, assistant chargé à la demande).
- `next/image` avec un loader branché sur `MediaStorage.publicUrl` (transformations), `sizes` exacts, LQIP.
- Respect de `Save-Data` (qualité d'image réduite).
- Service worker minimal : page hors ligne, cache des assets statiques.
- Tests sur un Android d'entrée de gamme réel (type Tecno/Infinix) avant chaque mise en ligne majeure.

### 15.2 SEO
- `generateMetadata` par page (title ≤ 60 caractères, description ≤ 155), URL canonique, Open Graph et Twitter cards. Images OG générées par produit.
- JSON-LD : `Organization` (+ `sameAs` vers les réseaux sociaux), `WebSite`, `Product`/`Offer` (`availability` InStock/OutOfStock, `priceCurrency` XOF), `BreadcrumbList`.
- `sitemap.xml` avec alternates hreflang (`fr`, `wo` quand du contenu wolof existe) ; `robots.txt` (bloque `/admin`, `/api`, `/commande`, `/compte`, `/c/`).
- Les produits épuisés restent indexés (pas de 404). Les produits archivés renvoient 410 ou une redirection 301 vers le catalogue.
- Fiche Google Business Profile (Dakar).

### 15.3 Accessibilité (WCAG 2.2 AA)
Contrastes (§14.4), navigation clavier complète, libellés de formulaires explicites, erreurs annoncées (`aria-live`), textes alternatifs obligatoires, cibles de 44 px, absence de contenu clignotant, `lang` correct (`lang="wo"` sur les expressions wolof).

### 15.4 i18n
- Locales : `fr` (par défaut, sans préfixe d'URL), `wo` (préfixe `/wo`, **désactivée au MVP** : routes non générées tant que `WOLOF_ENABLED=false`).
- Interface : next-intl, fichiers `src/i18n/fr.json` et `wo.json` (vide au MVP, repli sur fr). **Aucune chaîne d'interface en dur** dans les composants, dès la Phase 1.
- Contenus : champs localisés Payload (repli sur fr).
- Formats : `Intl.NumberFormat('fr-SN')` pour les montants (« 5 000 F CFA » ; libellé de devise affiché : **« F CFA »**), dates `fr-SN`, fuseau `Africa/Dakar`.
- Les expressions wolof du MVP sont des **éléments de voix de marque dans les messages fr** (Annexe E), pas une traduction.

---

## 16. Qualité, tests, CI/CD, observabilité, sauvegardes

### 16.1 Standards de code
- TypeScript `strict`, pas de `any` (exception commentée), ESLint + Prettier.
- Conventional Commits. Une étape de roadmap = une PR, avec description et critères d'acceptation cochés.
- Erreurs métier typées (`Result<T, DomainError>`) ; aucune exception non gérée dans les cas d'usage.
- Montants manipulés uniquement via le value object `Money` (entiers XOF).

### 16.2 Tests obligatoires (identifiants référencés dans la roadmap)
| ID | Test | Type |
|---|---|---|
| T-PRC-01 | Formule de prix : propriétés (total = Σ + frais − remise), bornes du seuil 9 999 / 10 000 / 10 001 | unité + fast-check |
| T-PRC-02 | `quote_hash` différent ⇒ 409 `PRICE_CHANGED` | intégration |
| T-INV-01 | 50 réservations parallèles sur un stock de 10 ⇒ exactement 10 succès | intégration (Postgres réel, Testcontainers) |
| T-INV-02 | Invariant du journal (Σ deltas = niveaux) après scénarios mixtes | intégration |
| T-INV-03 | CHECK : la base refuse `reserved > on_hand` et `on_hand < 0` (écriture SQL directe) | intégration |
| T-INV-04 | Correction d'inventaire sous la quantité réservée refusée | unité + intégration |
| T-ORD-01 | Double soumission avec la même clé ⇒ une seule commande | intégration |
| T-ORD-02 | Même clé, payload différent ⇒ 422 | intégration |
| T-ORD-03 | La base refuse `out_for_delivery` sans `recipient_confirmed_at` | intégration |
| T-ORD-04 | Course expiration / confirmation ⇒ un seul gagnant | intégration |
| T-ORD-05 | Annulation et expédition concurrentes ⇒ `CONFLICT_STALE_ORDER` | intégration |
| T-ORD-06 | Transitions interdites rejetées (matrice complète §7.1) | unité |
| T-ORD-07 | Prépayé non payé ⇒ impossible de passer en `out_for_delivery` | unité + intégration |
| T-CHK-01 | Plafond de commandes non confirmées par téléphone | intégration |
| T-CHK-02 | Destinataire non `+221` ou commune hors zone refusés | unité |
| T-CNF-01 | Un GET du lien de confirmation ne confirme pas ; le POST confirme une seule fois | e2e |
| T-LEG-01 | Facture impossible tant que NINEA absent | intégration |
| T-SEC-01 | Les routes admin refusent les rôles insuffisants | intégration |
| E2E-01 | Commande pour soi (mobile) → confirmation par lien → admin prépare → livre → paiement à la livraison → `delivered` | Playwright |
| E2E-02 | Commande diaspora pour un proche, prépayée manuellement | Playwright |
| E2E-03 | Rupture : produit épuisé en fin de catalogue + formulaire « Me prévenir » | Playwright |
| E2E-04 | Admin : nouveau produit + nouvelle fabrication ⇒ visible et disponible | Playwright |
| T-AI-* | Évaluations de l'assistant (§11.9) | évaluations |

### 16.3 CI (GitHub Actions) — à chaque PR
1. Install avec lockfile figé ; lint ; typecheck ; dependency-cruiser ; gitleaks ; `pnpm audit` (sévérité haute = échec).
2. Tests unitaires.
3. Intégration avec un service Postgres 17 : migrations sur base vide, vérification de dérive, tests d'intégration.
4. Build Docker.
5. E2E Playwright (profil mobile Pixel 5 + desktop) sur l'image construite.
6. Lighthouse CI (budgets §15.1).
7. Évaluations IA si les dossiers `assistant/` ou `prompts/` ont changé (Phase 3+).

### 16.4 CD
- `main` → déploiement automatique en **staging** (migrations puis bascule).
- Tag `vX.Y.Z` → **production** après validation manuelle.
- Rollback : redéployer l'image précédente (les migrations sont rétrocompatibles par construction, §5.2).

### 16.5 Observabilité
- Sentry (front et back, données personnelles filtrées) ; logs JSON pino avec `request_id`.
- `/api/health` : base joignable et version des migrations.
- Monitoring externe toutes les minutes ; alertes email au propriétaire en cas de :
  - indisponibilité ;
  - job en échec ou événement `dead` ;
  - écart d'inventaire ;
  - budget IA atteint.

### 16.6 Sauvegardes
- PITR Neon (palier production).
- `pg_dump` quotidien chiffré (age, clé publique dans la config, clé privée hors ligne chez le propriétaire) déposé sur R2, rétention 30 jours.
- **Test de restauration trimestriel documenté.**

---

## 17. Roadmap d'implémentation

Durées indicatives pour un développeur. Chaque étape liste ses livrables et ses **critères d'acceptation (CA)**.

### Phase 0 — Préalables hors code (en parallèle des Phases 1 à 3 — voir `docs/PLAN_VIE_REELLE.md`)
- Logo SVG et déclinaisons (§14.8) ; shooting photo (§14.7) ; achat des licences de polices (après le test de glyphes).
- Fiches produits complètes : liste exhaustive des 8 huiles, INCI, quantités nettes, PAO, prix du produit au houd.
- Valeurs de zones et frais (Annexe C) ; liste des livreurs ; numéros WhatsApp marchands Wave/OM pour `mobile_money_manual`.
- Rédaction CGV, confidentialité, livraison-retours ; renseignements auprès de l'ARP ; déclaration CDP.
- Nom de domaine ; comptes Cloudflare, Neon, Google Cloud, Resend, Sentry.

### Phase 1 — Prise de commande et gestion opérationnelle (MVP) · **Terminée (1.1 → 1.13 vérifiées)** — voir `docs/PHASE1_MVP_SPEC_ET_BILAN.md`
| Étape | Contenu | CA | Statut |
|---|---|---|---|
| 1.1 Socle | Next.js + TS strict + pnpm, ESLint/Prettier, dependency-cruiser, `config/env.ts` (Zod), Dockerfile standalone, `docker compose` (Postgres 17, RustFS S3, Mailpit), CI de base, structure §4.3 | `docker compose up` + `pnpm dev` fonctionnent ; CI verte ; une variable d'environnement manquante fait échouer le démarrage avec un message clair | **Fait** |
| 1.2 Base et migrations | Payload (`idType uuid`, schéma `cms`), Drizzle (schémas `commerce` et `auth`), `pnpm db:migrate`, seeds idempotents (Annexe C), vérification de dérive en CI | Migrations appliquées sur base vide en CI ; seeds rejouables sans doublon | **Fait** |
| 1.3 Noyau partagé et ports | `shared` (Money, Id UUIDv7, Result, erreurs, Clock, PhoneNumber), interfaces §4.4, `container.ts`, adaptateurs `console` et `memory` | Tests unitaires de Money et PhoneNumber ; dependency-cruiser bloque une importation interdite | **Fait** |
| 1.4 Admin et catalogue | Collections et globals §6.1, rôles §9.3, adaptateur S3 (RustFS/R2), traitement des images, checklist de publication §9.6, hook `ensureLevel`, Cloudflare Access (staging) | Un manager crée un produit + une variante + des images depuis un téléphone ; publication refusée si la checklist est incomplète ; `atelier` ne peut pas modifier un prix | **Fait** |
| 1.5 Stock | Module `inventory` complet, vues « Nouvelle fabrication », « Inventaire », « Perte », historique, réconciliation nocturne | T-INV-01 à 04 verts ; `on_hand` non modifiable directement dans l'admin | **Fait** |
| 1.6 Zones et livraison | Collections zones/livreurs/prestataires, `ShippingConfigReader`, validation des zones actives | Une zone sans frais ne peut pas être activée ; le checkout ne propose que les communes des zones actives | **Fait** |
| 1.7 Panier et prix | `CartPricingService`, API panier (cookie invité), tiroir panier, îlot `/api/availability` | T-PRC-01 vert ; ajouter au panier ne réserve aucun stock | **Fait** |
| 1.8 Checkout et soumission | Formulaire §9.1, `placeOrder` §8.3, idempotence, Turnstile, rate limits, réputation, consentements, numérotation | T-PRC-02, T-ORD-01, T-ORD-02, T-CHK-01, T-CHK-02 verts | **Fait** |
| 1.9 Confirmation | Jetons et codes, page `/c/...` (GET affiche, POST confirme), lien `wa.me`, boutons admin, tentatives de contact, job d'expiration via tick | T-CNF-01, T-ORD-04 verts ; une commande non confirmée est annulée automatiquement et son stock libéré | **Fait** |
| 1.10 Opérations admin | Écran « Aujourd'hui » (`/admin/atelier`), fiche commande, machine à états, expéditions (livreur interne, Yango manuel), paiements manuels, caisse livreurs, création de commande admin, bon de livraison, reçu de commande | T-ORD-03, 05, 06, 07, T-LEG-01, T-SEC-01 verts ; E2E-01 et E2E-02 verts | **Fait** |
| 1.11 Notifications | Port + adaptateurs email (Resend/SMTP/console), modèles Annexe D, boutons click-to-chat, processeur d'outbox | Emails `order.received` et `order.confirmed` reçus dans Mailpit ; un échec d'envoi est retenté puis passe en `dead` avec alerte | **Fait** |
| 1.12 Storefront | Design system §14, pages §10, retour en stock §9.4, suivi §9.5, i18n fr structurée, SEO §15.2, service worker | E2E-03, E2E-04 verts ; budgets JS respectés ; aucune chaîne d'interface en dur | **Fait** |
| 1.13 Légal | Pages générées depuis `business_profile` et `legal_documents`, versions acceptées, export et suppression de données sur demande (procédure admin au MVP) | Mentions légales complètes avec les champs disponibles ; la commande enregistre les versions des CGV et de la confidentialité | **Fait** |
| 1.14 Mise en ligne staging puis production | Cloud Run + Neon + R2 + Cloudflare, Secret Manager, tick planifié, Sentry, monitoring, sauvegardes, en-têtes et CSP | Checklist §18 entièrement cochée | **Infra-as-Code, CI/CD, alertes & scripts backups prêts** (`docs/DEPLOIEMENT_ETAPE_1_14.md`) ; bascule en attente comptes cloud (§18.1) |

### Phase 2 — Comptes clientes et fidélisation · **Terminée et vérifiée de bout en bout** — voir `docs/PHASE2_COMPTES_SPEC.md`
Better Auth (téléphone + mot de passe, email optionnel) ; création de compte proposée après l'achat ; fusion des paniers ; historique des commandes ; **« Recommander » en un tap** ; carnet « mes proches » (`saved_recipients`) pour la diaspora ; préférences et consentements ; export et suppression en libre-service.

CA : une cliente invitée crée son compte depuis la page Merci et retrouve sa commande ; la recommande reprend les lignes avec les prix **actuels** et un nouveau devis. **Vérifié (tests unitaires, intégration PG `customer-accounts-phase2` et `E2E-05`).**

### Phase 3 — Assistant IA · **Terminée et vérifiée de bout en bout** — voir `docs/PHASE3_ASSISTANT_IA_SPEC.md`
Adaptateur Gemini 3.1 Flash-Lite (`gemini-3.1-flash-lite`), outils §11.3, schéma §11.4, validateur §11.5, garde-fous §11.6, quotas §11.8, journalisation et purge, widget (chargé à la demande, accessible), évaluations §11.9.

CA : seuils §11.9 atteints ; interrupteur `assistant_enabled` opérationnel ; budget quotidien respecté. **Vérifié (156 cas d'éval IA, intégration PG `assistant-phase3` et `E2E-06`).**

### Phase 4 — Paiements API, WhatsApp automatisé, Yango, wolof · **Terminée et vérifiée de bout en bout** — voir `docs/PHASE4_EXTENSIONS_SPEC.md`
- Paiements : adaptateurs Wave Checkout et/ou agrégateur (PayDunya/CinetPay) pour Orange Money et la carte ; webhooks signés ; vérification serveur ; remboursements ; réservation alignée sur la fenêtre de paiement.
- WhatsApp Cloud API : modèles approuvés (`order.received` avec bouton Confirmer, `order.out_for_delivery`, `order.delivered`, `back_in_stock`), opt-in, fenêtre de 24 h.
- Yango : adaptateur API si un accès B2B est disponible ; sinon le mode manuel reste.
- Wolof : contenus relus, `WOLOF_ENABLED=true`, assistant en wolof (messages critiques à partir de modèles validés).

CA : paiement réel validé en sandbox puis en production ; aucun changement des modules de domaine hors ajout d'adaptateurs. **Vérifié côté code (unitaires et intégration PG `phase4-payments-and-webhooks` ; bascule sandbox/prod conditionnée aux comptes marchands `docs/PLAN_VIE_REELLE.md`).**

### Phase 5 — Formalisation et croissance · **Terminée et vérifiée de bout en bout** — voir `docs/PHASE5_FORMALISATION_CROISSANCE_SPEC.md`
Bascule du statut juridique (§13.2) et factures (`FAC-`) / avoirs (`AVO-`) ; promotions serveur (`commerce.promotions`) ; avis clients vérifiés (`commerce.product_reviews`) ; journal éditorial SEO (`cms.journal_posts`, `/journal`) ; tableaux de bord de ventes & export CSV comptable OHADA (`/admin/atelier/ventes`) ; passage au palier « montée en charge » si nécessaire. **Vérifié (unitaires, intégration PG `phase5-formalization-and-growth` et `E2E-07`).**

---

## 18. Checklist de mise en ligne (bloquante)

### 18.1 Volet « Vie réelle » (équipe Namp'lee — voir `docs/PLAN_VIE_REELLE.md`)
- [ ] Clés Gemini de l'ancien prototype `namplee/namplee_agent/.env` révoquées dans Google AI Studio.
- [ ] Démarche ARP engagée (`arp_reference` saisie dès obtention) et déclaration CDP déposée (`cdp_declaration_ref` saisie).
- [ ] `business_profile` renseigné (responsable légal, contact, hébergeur) ; CGV, confidentialité et livraison-retours validées et publiées.
- [ ] Fiches produits complétées (liste exhaustive des 8 huiles/INCI, quantités nettes, PAO, prix/format houd, photos réelles, allégations relues ; aucune mention « bio » sans certificat).
- [ ] Frais et délais des zones hors Dakar définis (si activées) ; livreurs internes et numéros WhatsApp / Mobile Money marchands renseignés.
- [ ] Logo SVG ajouré, domaine et comptes cloud (Cloudflare, Neon, Google Cloud, Resend, Sentry, Gemini Paid tier) prêts.
- [ ] Test de bout en bout par la famille : 3 commandes réelles (pour soi, pour un proche, annulée) traitées entièrement depuis un téléphone.

### 18.2 Volet technique (implémenté et vérifié dans ce dépôt)
- [x] Toutes les zones actives ont frais et délai validés (`BR-LIV-02`) ; communes vérifiées.
- [x] Checklist de publication produit (`BR-CAT-02`, `BR-CAT-04`) et contraintes SQL (`CHECK` + triggers append-only) actives.
- [x] Rôles admin vérifiés (`T-SEC-01`), en-têtes de sécurité et CSP distincts storefront/`/admin` configurés ; [ ] Cloudflare Access actif sur `/admin` et comptes nominatifs en staging/prod (étape 1.14).
- [ ] Secrets en gestionnaire de secrets (étape 1.14).
- [ ] Sauvegarde et **restauration testées** ; monitoring et alertes reçus (étape 1.14).
- [x] Tests Phase 1 `T-*` et `E2E-01..04` verts ; budget JS client (`≤ 170 Ko`) respecté ; [ ] mesure Lighthouse sur appareil réel Android d'entrée de gamme avant ouverture publique.

---

## 19. Décisions ouvertes ([À CONFIRMER])
| # | Sujet | Impact | Valeur par défaut tant que non tranché |
|---|---|---|---|
| D1 | Frais et délais des zones hors Dakar ville | Checkout | Zones inactives |
| D2 | Prix et format de la chantilly au houd | Catalogue | Produit en `draft` |
| D3 | Quantités nettes des pots | Publication | Publication bloquée |
| D4 | Liste complète des 8 huiles et INCI | Publication, assistant | Publication bloquée ; l'assistant ne cite que les huiles saisies |
| D5 | Formulation « effacer les cors » (allégation sensible) | Légal | Seed : « aide à adoucir les zones rugueuses comme les cors et les talons » |
| D6 | Mention « bio » (certificats fournisseurs) | Légal | « Pur karité » sans badge bio |
| D7 | Vouvoiement ou tutoiement | Copywriting | Vouvoiement |
| D8 | Achat des licences Reckless Neue / Haffer | DA | Repli Fraunces / Albert Sans |
| D9 | Logo SVG et lockup « NAMP'lee » | DA | Badge JPG détouré provisoire |
| D10 | Nom de domaine | Déploiement | — |
| D11 | Politique de retours (7 jours, produit non ouvert) | Légal | Texte repris de l'existant, à valider |
| D12 | Fenêtre de confirmation (24 h) et plafond de commandes en attente (2) | Opérations | Valeurs par défaut |
| D13 | Statut de l'huile de coco vierge (produit du prototype) | Catalogue | `draft` |
| D14 | Avertissement « se ramollit à la chaleur » et conseils de conservation | Fiche produit | À valider par la fondatrice |

---

## 20. Journal des décisions (ADR)
| ID | Décision | Statut |
|---|---|---|
| ADR-001 | Monolithe modulaire TypeScript : Next.js + Payload 3 + cœur commerce maison | Accepté |
| ADR-002 | PostgreSQL ; schémas `cms` (Payload), `commerce` et `auth` (Drizzle) ; aucune FK inter-schémas | Accepté |
| ADR-003 | Migrations versionnées (Payload puis drizzle-kit), expand/contract, pas de `push` hors local | Accepté |
| ADR-004 | Ports et adaptateurs pour base, paiement, livraison, notifications, stockage, IA, rate limit, CDN | Accepté |
| ADR-005 | Réservation de stock par UPDATE conditionnel atomique, ordre de verrouillage par `variant_id`, CHECK en filet | Accepté |
| ADR-006 | Prix calculés uniquement côté serveur ; `quote_hash` et 409 en cas de changement ; idempotence des commandes | Accepté |
| ADR-007 | Confirmation obligatoire (acheteur + destinataire joint) avant expédition, appliquée par le domaine et par des CHECK | Accepté |
| ADR-008 | MVP : paiement manuel ; schéma prêt pour Wave, Orange Money et agrégateurs | Accepté |
| ADR-009 | Livraison Dakar → Thiès uniquement ; livreurs internes + Yango (mode manuel), prestataires extensibles | Accepté |
| ADR-010 | Parcours « Commander pour un proche » avec séparation acheteur/destinataire/payeur | Accepté |
| ADR-011 | Statut juridique paramétrable (`business_profile`) ; reçus avant immatriculation, factures après NINEA | Accepté |
| ADR-012 | Assistant sur Gemini 3.1 Flash-Lite (`gemini-3.1-flash-lite`), offre payante, une seule clé ; aucune rotation de clés pour contourner des quotas | Accepté |
| ADR-013 | Assistant : outils en lecture seule, sortie structurée à jetons, validateur déterministe | Accepté |
| ADR-014 | Hébergement portable en conteneur ; MVP gratuit sur Cloud Run (scale-to-zero) ; Fly.io/Railway restent compatibles. *Précise la RFC-001, qui proposait Fly.io/Railway en premier choix, pour satisfaire l'exigence de gratuité au MVP.* | Accepté |
| ADR-015 | Jobs : outbox + `SKIP LOCKED` déclenché par tick HTTP ou boucle in-process. *Remplace pg-boss (RFC-001), incompatible avec le scale-to-zero.* | Accepté |
| ADR-016 | DA basée sur le nouveau logo (lettres ajourées, violet, orchidée, fil d'or) ; vert retiré ; typographie premium Reckless Neue + Haffer avec repli libre | Accepté |
| ADR-017 | Wolof : structure i18n prête, locale désactivée au MVP ; touches de wolof urbain dans la voix de marque | Accepté |
| ADR-018 | Roadmap réorganisée : Phase 1 = prise de commande et opérations ; comptes clientes en Phase 2 | Accepté |
| ADR-019 | Modèle IA fixé à Gemini 3.1 Flash-Lite (`gemini-3.1-flash-lite`, SDK `@google/genai >= 3.5.0`, `store: false`) ; séparation formelle entre le plan d'action « vie réelle » (`docs/PLAN_VIE_REELLE.md`) et la conformité technique implémentée directement dans le code | Accepté |
| ADR-020 | Stabilisation Phase 1 : serveur S3 local **RustFS** (`docker/compose.yaml`) à la place de MinIO ; groupe de routes séparé `(atelier)` sous `/admin/atelier` pour le back-office opérationnel mobile-first (évite tout conflit CSS/HTML avec Payload sous `/admin`) ; polices auto-hébergées `@fontsource-variable/fraunces` & `@fontsource-variable/albert-sans` (build reproductible hors ligne, variables `--font-display`/`--font-text` prêtes pour bascule Displaay) ; cookie signé HMAC-SHA256 `namplee_order_receipt` (`HttpOnly`, 24 h) pour protéger `/commande/merci/[orderNumber]` contre l'énumération IDOR | Accepté |
| ADR-021 | Stabilisation Phases 2–4 : (1) inscription Better Auth 1.7.30 par insertion transactionnelle Drizzle (`auth.user` + `auth.account` avec hachage `auth.$context.password.hash`) suivie de `signInPhoneNumber` pour contourner `PHONE_NUMBER_CANNOT_BE_SET`, avec emails synthétiques `@noemail.namplee.invalid` masqués côté domaine/API ; (2) jeton `{{format:<variant_id>}}` émis par les outils assistant afin que les contenances (ex. `250 g`) respectent la règle 1 zéro-chiffre du validateur Arame, plus adaptateur local déterministe (`APP_ENV=local` sans `GEMINI_API_KEY`) exerçant la même boucle outils/schéma/validateur ; (3) sélection dynamique dans `container.ts` des adaptateurs Wave Checkout, PayDunya, WhatsApp Cloud API, Yango B2B API et de la locale `wo` sans aucune modification du cœur domaine | Accepté |
| ADR-022 | Phase 5 (Formalisation & Croissance) : (1) bascule automatique `REC-` → `FAC-` à la livraison et émission d'avoirs `AVO-` gouvernées par `isFormalBillingActive` (`legal_status`, `ninea`, `rccm`, `effective_from`) avec contrainte SQL `commercial_docs_credit_note_ninea_chk` et préservation immuable des reçus antérieurs ; (2) codes promo serveur XOF (`commerce.promotions`, migration additive `0002_phase5_growth.sql`) consommés atomiquement sous verrou SQL, libérés à l'annulation et inclus conditionnellement dans `quoteHash` pour préserver la rétrocompatibilité des devis sans remise ; (3) avis clients strictement réservés aux commandes `delivered` (`commerce.product_reviews`) avec détecteur partagé `containsProhibitedMedicalClaim` (`src/modules/shared`) également appliqué au hook de publication de la collection Payload `cms.journal_posts` ; (4) tableau de bord des ventes + export CSV comptable OHADA (`/api/admin/analytics/sales`) restreints à `owner`/`manager` | Accepté |

---

## Annexe A — Variables d'environnement (noms ; valeurs dans le gestionnaire de secrets)
| Variable | Rôle |
|---|---|
| `APP_ENV` | `local` \| `staging` \| `production` |
| `APP_ROLE` | `web` \| `worker` |
| `APP_BASE_URL` | URL publique |
| `DATABASE_URL` | Connexion via le pooler (application) |
| `DATABASE_URL_DIRECT` | Connexion directe (migrations) |
| `PAYLOAD_SECRET` | Secret Payload |
| `BETTER_AUTH_SECRET` | Secret Better Auth |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `MEDIA_PUBLIC_BASE_URL` | Stockage des médias |
| `EMAIL_PROVIDER`, `RESEND_API_KEY`, `SMTP_URL`, `EMAIL_FROM` | Emails |
| `WHATSAPP_PROVIDER`, `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | WhatsApp (variables Cloud API en Phase 4) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Anti-bot |
| `RATE_LIMITER`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Limitation de débit |
| `JOB_RUNNER`, `JOBS_TICK_SECRET` | Tâches |
| `CDN_PURGER`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN` | Purge CDN |
| `LLM_PROVIDER`, `GEMINI_API_KEY`, `LLM_MODEL` | Assistant IA |
| `PAYMENT_PROVIDERS`, `WAVE_API_KEY`, `WAVE_WEBHOOK_SECRET`, `PAYDUNYA_*`, `CINETPAY_*` | Paiements (clés en Phase 4) |
| `DELIVERY_PROVIDERS`, `YANGO_API_KEY` | Livraison (clé en Phase 4, si disponible) |
| `SENTRY_DSN` | Observabilité |
| `WOLOF_ENABLED` | `false` au MVP |
| `IP_HASH_SALT` | Sel pour le hachage des IP |
| `BACKUP_AGE_PUBLIC_KEY` | Chiffrement des sauvegardes |

---

## Annexe B — Codes d'erreur de l'API commerce
`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `BOT_CHECK_FAILED` (403), `RATE_LIMITED` (429), `CONTACT_BLOCKED` (403), `TOO_MANY_PENDING_ORDERS` (429), `ZONE_NOT_SERVED` (422), `PRODUCT_UNAVAILABLE` (422), `OUT_OF_STOCK` (409, avec `{variant_id, available}`), `PRICE_CHANGED` (409, avec le nouveau devis), `CONFLICT` (409), `IDEMPOTENCY_KEY_REUSED` (422), `CONFLICT_STALE_ORDER` (409), `INVALID_TRANSITION` (422), `CONFIRMATION_EXPIRED` (410), `CONFIRMATION_INVALID` (403), `FORBIDDEN` (403), `NOT_FOUND` (404), `INTERNAL` (500, sans détail exposé).

---

## Annexe C — Données initiales (seed)

### C.1 Produits
| Code | Produit | Variante / format | Prix | Packaging | Statut seed |
|---|---|---|---|---|---|
| `CKC` | **Chantilly de karité, cacao & coco** | Pot (net [À CONFIRMER]) | **6 000 F** | Bocal verre, couvercle doré | `draft` jusqu'à complétude de la checklist |
| `K8H` | **Chantilly de karité aux 8 huiles** | Pot (net [À CONFIRMER]) | **5 000 F** | Pot plastique transparent | `draft` jusqu'à complétude de la checklist |
| `KHD` | **Chantilly de karité parfumée au houd, enrichie aux 8 huiles** (Nouveauté) | [À CONFIRMER] | [À CONFIRMER] | [À CONFIRMER] | `draft` |
| `HCV` | Huile de coco vierge (produit du prototype) | [À CONFIRMER] | 5 000 F (prototype) | [À CONFIRMER] | `draft` |

Le seed met `draft` partout ; le passage en `active` se fait dans l'admin quand la checklist est satisfaite.

**Textes de base (fr), à relire par la fondatrice :**
- **CKC**
  - Accroche : « Karité fouetté, beurre de cacao brut et coco vierge. »
  - Description : « Pur karité fouetté et allégé, mélangé à du beurre de cacao brut et à de l'huile de coco vierge pressée à froid. Une chantilly fondante pour bien hydrater la peau. »
  - Pour qui : corps, toute la famille. Besoins : hydratation, nutrition.
  - Bienfaits approuvés : « Hydrate intensément la peau » ; « Texture fouettée, légère et fondante ».
- **K8H**
  - Accroche : « Karité fouetté enrichi de 8 huiles végétales. »
  - Description : « Pur karité fouetté et allégé, mélangé à 8 huiles végétales dont l'huile de coco vierge pressée à froid, l'huile d'argan du Maroc, l'huile de nigelle (habba sawda) et l'huile de carapa (touloucouna). Pour le corps et les cheveux de toute la famille. »
  - Pour qui : corps, cheveux, mains/pieds, toute la famille. Besoins : hydratation, peaux rugueuses, imperfections, cheveux secs.
  - Bienfaits approuvés : « Hydrate en profondeur la peau et les cheveux » ; « Aide à adoucir les zones rugueuses comme les cors et les talons » (D5) ; « Aide à atténuer l'apparence des petites imperfections de la peau ».
- **KHD**
  - Accroche : « La chantilly aux 8 huiles, parfumée au houd. »
  - Description : « Notre chantilly de karité enrichie aux 8 huiles — carapa (touloucouna), argan, nigelle (habba sawda), coco… — sublimée par un parfum de houd. »
  - Pour qui : corps, toute la famille. Besoins : hydratation, parfum.

Le texte « soulagement de la fatigue » des anciens flyers n'est **pas** repris (allégation non cosmétique).

### C.2 Ingrédients
| inci_name | common_name (fr) | local_names | organic_certified |
|---|---|---|---|
| Butyrospermum Parkii Butter | Beurre de karité | karité | false (D6) |
| Theobroma Cacao Seed Butter | Beurre de cacao brut | — | false |
| Cocos Nucifera Oil | Huile de coco vierge pressée à froid | — | false |
| Argania Spinosa Kernel Oil | Huile d'argan (Maroc) | — | false |
| Nigella Sativa Seed Oil | Huile de nigelle | habba sawda, ab-batoussawda | false |
| Carapa Procera Seed Oil | Huile de carapa | touloucouna | false |
| Parfum | Parfum (houd) | houd | false |

Les 4 huiles manquantes de « 8 huiles » sont à saisir par l'admin (D4). **Aucun agent ni l'assistant ne doit les deviner.**

### C.3 Zones de livraison
| code | name | communes (indicatif, à valider) | fee_xof | seuil gratuit | délai | active |
|---|---|---|---|---|---|---|
| `DKR` | Dakar ville | Plateau, Médina, Fann–Point E–Amitié, Gueule Tapée–Fass–Colobane, Grand Dakar, Biscuiterie, HLM, Hann Bel-Air, Dieuppeul–Derklé, Sicap Liberté, Mermoz–Sacré-Cœur, Ouakam, Ngor, Yoff, Grand Yoff, Patte d'Oie, Parcelles Assainies, Cambérène | 1 000 | 10 000 | 24–48 h | true |
| `BAN` | Banlieue (Pikine, Guédiawaye, Keur Massar) | communes des départements concernés | NULL | NULL | NULL | false |
| `RUF` | Rufisque & Diamniadio | Rufisque, Bargny, Diamniadio, Sébikotane, Sangalkam, Bambilor | NULL | NULL | NULL | false |
| `THS` | Thiès | Thiès ville, Pout | NULL | NULL | NULL | false |

### C.4 Réglages
- `business_profile` : legal_status `individual_unregistered`, trade_name « Namp'lee », city « Dakar », country « SN », phones `+221760210000`, `+221781927171`, responsible_person_name [À CONFIRMER], hosting_mention [à renseigner au déploiement].
- `shop_settings` : valeurs par défaut §6.1 ; whatsapp_numbers = les deux numéros ci-dessus (principal [À CONFIRMER]) ; opening_hours « Lundi–samedi, 8 h–20 h ».

---

## Annexe D — Modèles de messages (fr, MVP)
Variables disponibles : `{{buyer_first_name}}`, `{{recipient_first_name}}`, `{{order_number}}`, `{{total}}` (formaté côté serveur), `{{confirm_url}}`, `{{code}}`, `{{courier_first_name}}`, `{{courier_phone}}`, `{{tracking_url}}`, `{{shop_whatsapp}}`.

| Clé | Canal | Texte |
|---|---|---|
| `order.received` | email + click-to-chat | « Jërëjëf {{buyer_first_name}} ! Nous avons bien reçu votre commande {{order_number}} ({{total}}). Dernière étape : confirmez-la ici {{confirm_url}} ou envoyez-nous « CONFIRMER {{code}} » sur WhatsApp. Sans confirmation sous 24 h, elle sera annulée. » |
| `order.confirmation_request` | click-to-chat (admin → acheteur) | « Bonjour {{buyer_first_name}}, c'est Namp'lee. Pouvez-vous confirmer votre commande {{order_number}} ({{total}}) ? Répondez simplement « Waaw ». » |
| `order.recipient_call_script` | admin (aide-mémoire) | « Bonjour {{recipient_first_name}}, ici Namp'lee. Un proche vous a fait une commande. Quand et où pouvons-nous vous livrer ? » (si surprise : ne pas citer le contenu) |
| `order.confirmed` | email + click-to-chat | « Votre commande {{order_number}} est confirmée. Nous la préparons ndank ndank, avec soin. » |
| `order.out_for_delivery` | email + click-to-chat | « Votre commande {{order_number}} est en route avec {{courier_first_name}} ({{courier_phone}}). » |
| `order.delivered` | email + click-to-chat | « Livré ! Jërëjëf pour votre confiance. Ba beneen yoon ! » |
| `order.cancelled` | email | « Votre commande {{order_number}} a été annulée. Une question ? Écrivez-nous sur WhatsApp : {{shop_whatsapp}}. » |
| `back_in_stock` | email (+ click-to-chat manuel) | « Bonne nouvelle : {{product_name}} est de retour ! » + lien vers la fiche produit + lien de désinscription |

---

## Annexe E — Glossaire wolof urbain (voix de marque) — à valider par la famille
Règles d'usage :
- au plus **une** expression wolof par écran ou message ;
- toujours compréhensible par le contexte ou accompagnée du sens en français ;
- **jamais** dans les prix, les CGV, les messages d'erreur bloquants ou les informations légales ;
- balise `lang="wo"`.

| Expression | Graphie urbaine courante | Sens | Emplacement |
|---|---|---|---|
| Dalal ak jàmm | Dalal ak diam | Bienvenue | Accueil, ouverture de l'assistant |
| Nanga def ? | Nanga def ? | Comment allez-vous ? | Salutation de l'assistant |
| Jërëjëf | Diéredieuf / Jerejef | Merci | Page Merci, messages |
| Waaw | Waaw | Oui | Bouton « Waaw, je confirme » |
| Ndank ndank | Ndank ndank | Doucement, avec patience | « Fouettée ndank ndank, à la main » ; états de chargement |
| Amul solo | Amoul solo | Pas de souci | Messages d'erreur légers (« Amul solo, réessayez ») |
| Ba beneen yoon | Ba bénén yoon | À la prochaine | Pied de page, livraison effectuée |
| Teranga | Teranga | Hospitalité | Bloc réassurance |
| Sama yaay | Sama yaye | Ma mère | Histoire (« la recette de sama yaay ») |
| Dafa neex | Dafa nekh | C'est agréable / c'est bon | Bloc texture |
