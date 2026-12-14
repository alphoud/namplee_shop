# Namp'lee — Spécification technique et fonctionnelle de la Phase 5 (Formalisation & Croissance)

| Champ | Valeur |
|---|---|
| Version | 1.1.0 |
| Date | 2026-12-14 |
| Statut | **Terminée et vérifiée de bout en bout (statique, unitaires, intégration PG, build prod & E2E-07)** |
| Référence architecture | [docs/ARCHITECTURE.md](./ARCHITECTURE.md) (§6.1, §6.3, §8, §13.2, §14.3, §17 Phase 5) |

---

## 1. Objectifs & Périmètre de la Phase 5

La Phase 5 prépare la montée en maturité juridique, commerciale et éditoriale de **Namp'lee** sans aucune rupture avec les Phases 1 à 4 ni aucune entorse aux invariants **R1–R7** :

1. **Bascule du statut juridique & facturation OHADA (§13.2)** :
   - Fonction pure `isFormalBillingActive(seller, at)` contrôlant `legalStatus !== 'individual_unregistered'`, présence de `ninea` et `rccm` non vides, et date d'effet `effectiveFrom <= at`.
   - À la livraison (`completeDelivery`), émission automatique d'une **facture fiscale** (`invoice`, numérotation sans trou `FAC-AAAA-NNNNN`) dès que l'immatriculation est effective, ou maintien du **reçu de commande** (`order_receipt`, `REC-AAAA-NNNNN`) tant que l'activité est en gestion personnelle.
   - Émission d'**avoirs** (`credit_note`, numérotation sans trou `AVO-AAAA-NNNNN`) sur remboursement/retour après immatriculation, avec garde domaine + contrainte SQL `CHECK` sur la présence du `ninea` dans `seller_snapshot`.
   - Immutabilité totale des documents déjà émis (instantané `seller_snapshot`, `buyer_snapshot`, `lines_snapshot`, `totals_snapshot`, `legal_mentions`), vue imprimable `/admin/atelier/commandes/[id]/document/[docId]` et accès client anti-IDOR `/api/account/orders/[id]/documents`.

2. **Promotions & codes avantage calculés serveur (`src/modules/promotions/`, R1 & R4)** :
   - Tables additives `commerce.promotions` et `commerce.promotion_redemptions` (migration `0002_phase5_growth.sql`).
   - Types de remise : `percentage_bps` (ex. `1000` = 10 %) ou `fixed_xof` (montant entier XOF), avec plancher `min_subtotal_xof`, plafond `max_discount_xof`, quota global `usage_limit`, quota par acheteur `per_customer_limit` et fenêtre `starts_at` / `ends_at`.
   - Calcul 100 % serveur dans `CartPricingService.quote(...)` (remise en entier XOF, recalcul TVA incluse sur l'assiette nette, inclusion dans `quoteHash` `ADR-006`).
   - Consommation atomique sous verrou SQL dans `PlaceOrderService` (`usage_count = usage_count + 1 WHERE usage_limit IS NULL OR usage_count < usage_limit`) et relâchement transactionnel en cas d'annulation de commande.
   - Gestion mobile-first `/admin/atelier/promotions` (`owner`, `manager`) et champ optionnel « Code avantage » sur `/commande`.

3. **Avis clients vérifiés (`src/modules/reviews/`, Loi 2021-25 & réglementation cosmétique §13.1)** :
   - Table additive `commerce.product_reviews` (`UNIQUE (order_id, product_id)`, `verified_purchase = true`).
   - Dépôt strictement réservé aux commandes **`delivered`** contenant effectivement le produit, avec preuve de propriété (session cliente propriétaire ou couple `orderNumber` + téléphone acheteur).
   - Garde partagée anti-allégations médicales interdites (`src/modules/shared/domain/cosmetic-claims.ts`) bloquant toute promesse thérapeutique au dépôt comme à la publication.
   - Modération `owner`/`manager` dans `/admin/atelier/avis`, affichage des avis vérifiés publiés sur `/produits/[slug]` et ajout conditionnel de `aggregateRating` dans le JSON-LD `Product` uniquement si `publishedCount >= 1`.

4. **Journal éditorial SEO (`cms.journal_posts`)** :
   - Collection Payload `JournalPosts` (`slug`, `title` L, `excerpt` L, `body` L, `category`, `reading_minutes`, `cover_image`, `related_products`, `status`, `published_at`, `seo`) avec garde d'allégations thérapeutiques à la publication et migration Payload versionnée (`migrations/cms/`).
   - Pages `/journal` et `/journal/[slug]` fidèles à la direction artistique carnet éditorial Namp'lee (§14.3), métadonnées OpenGraph + JSON-LD `Article` & `BreadcrumbList`, produits liés et inclusion dynamique dans `/sitemap.xml`.

5. **Tableaux de bord de ventes & export comptable OHADA (`/admin/atelier/ventes`)** :
   - Endpoint `GET /api/admin/analytics/sales?days=7|30|90|all&format=json|csv` strictement réservé aux rôles `owner` et `manager` (`403 FORBIDDEN` pour `atelier`, §9.3).
   - KPIs entiers XOF (`R4`) : CA encaissé net des remboursements, panier moyen, entonnoir de confirmation/livraison/annulation, part **Diaspora (« Commander pour un proche »)** vs local, top variantes, répartition par zone et par moyen de paiement, remises promo et TVA collectée incluse, plus export CSV comptable incluant les numéros `REC-...` / `FAC-...` / `AVO-...`.

---

## 2. Contraintes d'architecture & Qualité

- **Frontières hexagonales (`R3`)** : `src/modules/promotions/` et `src/modules/reviews/` respectent `.dependency-cruiser.cjs` (`0` violation).
- **Migrations versionnées (`ADR-003`)** : migration Drizzle additive `0002_phase5_growth.sql` (`drizzle-kit check` = 0 dérive) + migration Payload `phase5_journal_posts`, appliquées sur `namplee` et `namplee_test`.
- **Budget JS storefront (§15.1)** : toutes les routes boutique restent `≤ 170 kB` First Load JS (zéro librairie de graphiques client lourde).

---

## 3. Bilan de vérification (2026-12-14)

- **Vérifié au vert de bout en bout :**
  - `eslint`, `tsc --noEmit`, `dependency-cruiser` (0 violation R3 sur **276 modules** / **933 dépendances**), `drizzle-kit check` (0 dérive après `0002_phase5_growth.sql` + migration Payload `20261214_154934_phase5_journal_posts`).
  - Tests unitaires `tests/unit/phase5-growth.test.ts` (**5/5 passés** : `isFormalBillingActive`, `CartPricingService` avec codes promo & `quoteHash`, normalisation/éligibilité promo, anonymisation nom avis & garde allégations médicales).
  - Tests d'intégration PostgreSQL 17 `tests/integration/phase5-formalization-and-growth.test.ts` (**2/2 passés** : bascule automatique `REC-` → `FAC-` + avoir `AVO-` avec conservation immuable du reçu antérieur, concurrence sur code promo `usage_limit=1`, libération à l'annulation, cycle avis vérifié livré + modération + refus commande non livrée / allégation médicale).
  - Test E2E Playwright `tests/e2e/phase5-growth.spec.ts` (**`E2E-07` passé** : lecture `/journal` → `/journal/[slug]`, commande avec code promo serveur `- 1 000 F CFA` sur `/commande`, tableau de bord `/admin/atelier/ventes` & export CSV comptable OHADA).
  - Build production Next.js : `/journal` (`105 kB`), `/journal/[slug]` (`121 kB`), `/produits/[slug]` (`123 kB`), `/commande` (`124 kB`), `/admin/atelier/{ventes,promotions,avis}` (`103 kB`) — toutes sous `≤ 170 kB` First Load JS.
