# Namp'lee — Spécification technique et fonctionnelle de la Phase 2 (Comptes clientes & Fidélisation)

| Champ | Valeur |
|---|---|
| Version | 1.2.0 |
| Date | 2026-12-14 |
| Statut | **Terminée et vérifiée de bout en bout (statique, unitaires, intégration PG & E2E-05)** |
| Référence architecture | [docs/ARCHITECTURE.md](./ARCHITECTURE.md) (§4, §6.2, §6.3, §8, §12, §13, §17 Phase 2) |

---

## 1. Objectifs fonctionnels et critères d'acceptation

La Phase 2 permet aux clientes (Dakar/Thiès et diaspora) de créer un compte sans freiner l'achat invité, de retrouver leurs commandes, de recommander en un tap et d'enregistrer leurs proches au Sénégal.

### Critères d'acceptation (CA Phase 2)
1. **Inscription par téléphone + mot de passe (email optionnel)** : validation E.164 internationale (adaptée au Sénégal et à la diaspora), mot de passe ≥ 10 caractères protégé contre les mots de passe compromis, session `HttpOnly` via Better Auth (schéma `auth`).
2. **Création de compte post-achat depuis `/commande/merci/[orderNumber]`** : une cliente invitée venant de passer commande peut créer son compte en saisissant uniquement un mot de passe (nom, téléphone et email pré-remplis depuis le cookie signé `namplee_order_receipt` / la commande). Sa commande invitée est immédiatement rattachée à son compte (`commerce.orders.customer_user_id`).
3. **Fusion transactionnelle du panier invité vers le panier client** : à l'inscription ou à la connexion, si un cookie panier invité `namplee_cart` est présent, ses lignes sont fusionnées atomiquement dans le panier actif du compte client (en additionnant les quantités plafonnées à `maxQtyPerLine`, tout en respectant l'index unique `carts_active_customer_uidx`).
4. **Historique des commandes et détail sécurisé** : consultation de toutes les commandes rattachées au compte (contrôle anti-IDOR strict sur `customer_user_id`), statuts, montants et récapitulatif.
5. **« Recommander » en 1 tap (`POST /api/account/orders/[id]/reorder`)** : réinjecte les variantes encore actives et disponibles dans le panier actif du client, recalculées aux **prix actuels du catalogue serveur** avec génération d'un nouveau `quoteHash` (`R1`). Signale proprement les articles désormais archivés ou épuisés sans jamais réutiliser d'anciens prix.
6. **Carnet « Mes proches » (`commerce.saved_recipients`)** : CRUD complet des destinataires au Sénégal (téléphone `+221` obligatoire, zone active Dakar–Thiès, commune, quartier, repère, instructions, proche par défaut) + sélection en 1 tap sur `/commande` avec pré-remplissage acheteur.
7. **Préférences & consentements (`commerce.customer_profiles` & `commerce.consent_records`)** : gestion des opt-ins `marketing_email` et `marketing_whatsapp` avec traçabilité append-only dans `consent_records`.
8. **Libre-service CDP / RGPD** :
   - Export JSON téléchargeable de toutes les données personnelles du compte (profil, proches, commandes, consentements).
   - Suppression / anonymisation du compte protégée par **vérification du mot de passe actuel** : révocation des sessions, suppression des identifiants d'authentification et du carnet `saved_recipients`, anonymisation des PII sur `commerce.orders` tout en conservant intactes les lignes, totaux XOF et documents commerciaux exigés par la comptabilité OHADA (10 ans).

---

## 2. Modèle de données (tables déjà migrées en `0000_initial_commerce_auth.sql`)

Aucune nouvelle migration SQL n'est requise : le schéma initial provisionne déjà :
- `auth.user` (`id`, `name`, `email UNIQUE NOT NULL`, `phone_number UNIQUE NOT NULL`, `email_verified`, `phone_number_verified`, `created_at`, `updated_at`)
- `auth.session`, `auth.account`, `auth.verification`
- `commerce.customer_profiles` (`user_id PK`, `preferred_locale`, `marketing_email_opt_in`, `marketing_whatsapp_opt_in`, `deleted_at`, `anonymized_at`)
- `commerce.saved_recipients` (`id`, `user_id`, `label`, `recipient_name`, `recipient_phone_e164` avec `CHECK LIKE '+221%'`, `zone_id`, `commune`, `neighborhood`, `landmark`, `address_line`, `instructions`, `is_default`)
- `commerce.carts` (`customer_user_id`, contrainte `carts_owner_chk`, index partiel unique `carts_active_customer_uidx` sur `customer_user_id WHERE status = 'active'`)
- `commerce.orders` (`customer_user_id`, index `orders_customer_user_idx`)
- `commerce.consent_records` (append-only, `subject_type = 'user'`, `source = 'account'`)

### Gestion de l'email optionnel dans `auth.user`
La colonne `auth.user.email` est `NOT NULL UNIQUE` (standard Better Auth). Lorsqu'une cliente s'inscrit avec son numéro de téléphone **sans** renseigner d'adresse email :
- L'adaptateur synthétise un identifiant technique interne : `phone_<chiffres_e164>@noemail.namplee.invalid`.
- La fonction `isSyntheticEmail(email)` masque systématiquement cette valeur : l'API, l'UI, les emails transactionnels et l'export JSON retournent `email: null`. Aucun email n'est jamais envoyé vers `@noemail.namplee.invalid`.

---

## 3. Architecture hexagonale (`src/modules/accounts/` & adaptateurs)

Respect strict de la règle `R3` (zéro importation Next.js, Better Auth, Drizzle, Payload ou `process.env` dans `src/modules/accounts/`).

### 3.1 Domaine & Ports (`src/modules/accounts/`)
- `domain/account-types.ts` : types `CustomerIdentity`, `CustomerProfile`, `SavedRecipient`, `CustomerOrderSummary`, `CustomerOrderDetail`, `ReorderResult`, `CustomerDataExport`.
- `domain/password-policy.ts` :
  - `validateCustomerPassword(password)` : longueur minimale **10 caractères**, longueur max 128, rejet déterministe des mots de passe notoirement faibles/compromis (liste locale embarquée incluant les variantes Namp'lee/Dakar/Sénégal/classiques) afin d'assurer une protection immédiate même hors ligne en environnement local/CI.
- `domain/cart-merge.ts` :
  - `mergeCartLines(customerLines, guestLines, maxQtyPerLine)` : fonction pure fusionnant les quantités par `variantId` et plafonnant chaque ligne à `maxQtyPerLine` (10 par défaut), conservant la provenance `'ui'`/`'assistant'`.
- `ports/customer-auth-port.ts` : interface `CustomerAuthPort` (`registerWithPhone`, `loginWithPhone`, `logout`, `getSession`, `verifyPassword`, `deleteAuthUser`).
- `ports/account-repository.ts` : interface `AccountRepository` (profil, rattachement des commandes invitées par `orderNumber` + téléphone vérifié, liste/détail commandes anti-IDOR, CRUD `saved_recipients`, enregistrement `consent_records`, export et anonymisation atomique).
- `application/customer-account-service.ts` : `CustomerAccountService` orchestrant tous les cas d'usage métier, le rate limiting de connexion (`5 tentatives / 15 min` par IP + téléphone normalisé, erreur générique anti-énumération) et la fusion du panier.

### 3.2 Adaptateurs (`src/adapters/`)
- `src/adapters/auth/better-auth/index.ts` :
  - Instance Better Auth branchée sur `drizzleAdapter` pointant sur `authUsers`, `authSessions`, `authAccounts`, `authVerifications`.
  - `basePath: '/api/customer-auth'` (aucune collision avec Payload `/api/admins/*`).
  - Plugin `phoneNumber` (`requireVerification: false` au MVP).
  - Plugin `haveIBeenPwned` activé hors environnement local (`enabled: env.APP_ENV !== 'local'`) afin de ne pas bloquer hors ligne / en CI locale où la liste locale de `password-policy.ts` reste active.
  - Propagation explicite des en-têtes `Set-Cookie` retournés par Better Auth vers les `NextResponse` des routes `/api/account/*`.
- `src/adapters/db/drizzle/repositories/account-repository.ts` : implémentation Drizzle des opérations `AccountRepository` (dont anonymisation atomique conservant `subtotal_xof`, `discount_xof`, `shipping_fee_xof`, `total_xof` et `commercial_documents`).
- Extension de `src/modules/cart/` & `DrizzleCartRepository` :
  - `findActiveByCustomerUserId(userId)`, `createCustomerCart(userId, locale, expiresAt)`, `mergeGuestCartIntoCustomerCart(guestTokenHash, customerUserId, maxQtyPerLine, now, locale, expiresAt)`.
  - `CartService.getCartView` et `setItemQuantity` résolvent prioritairement le panier du `customerUserId` connecté avant de retomber sur le cookie invité.

---

## 4. Contrats d'API (`src/app/api/account/**`)

Toutes les routes de mutation vérifient `verifyMutationOrigin` (CSRF) et renvoient `Cache-Control: no-store`. Les routes protégées renvoient `401 UNAUTHORIZED` si aucune session cliente n'est active.

| Endpoint | Méthode | Rôle |
|---|---|---|
| `/api/account/register` | `POST` | Crée le compte (téléphone E.164, nom, mot de passe ≥ 10 car., email optionnel), fusionne `namplee_cart`, rattache la commande invitée issue du cookie signé `namplee_order_receipt` (si `linkOrderNumber` fourni), renvoie le cookie de session Better Auth. |
| `/api/account/login` | `POST` | Authentifie par téléphone + mot de passe (rate-limité 5/15 min, message générique anti-énumération), fusionne `namplee_cart`, renvoie le cookie de session. |
| `/api/account/logout` | `POST` | Révoque la session courante et expire le cookie de session. |
| `/api/account/me` | `GET` / `PATCH` | Lit ou met à jour le profil (`preferredLocale`, `marketingEmailOptIn`, `marketingWhatsappOptIn`) avec écriture append-only dans `consent_records`. |
| `/api/account/orders` | `GET` | Liste les commandes de la cliente connectée (tri décroissant par `placedAt`). |
| `/api/account/orders/[id]/reorder` | `POST` | Recalcule et ajoute les lignes disponibles au panier actif aux **prix actuels** ; renvoie le nouveau devis (`quoteHash`) + la liste des éventuelles variantes indisponibles/épuisées. |
| `/api/account/recipients` | `GET` / `POST` | Liste et crée un proche enregistré (`+221` + zone active Dakar–Thiès vérifiée). |
| `/api/account/recipients/[id]` | `PATCH` / `DELETE` | Modifie ou supprime un proche (contrôle strict `userId`). |
| `/api/account/privacy/export` | `GET` | Télécharge l'export JSON complet (`Content-Disposition: attachment`). |
| `/api/account/privacy/delete` | `POST` | Exige `{ password, confirmation: 'SUPPRIMER' }`, vérifie le mot de passe, anonymise le profil/commandes, supprime les proches et le compte `auth.user`, révoque la session. |

### Intégration dans les routes existantes
- `GET /api/cart` & `POST /api/cart/items` : résolvent la session cliente optionnelle et opèrent sur le panier du compte lorsqu'une cliente est connectée.
- `POST /api/orders` : rattache `customerUserId` à la commande créée et marque le panier client comme `converted` ; enrichit le cookie `namplee_order_receipt` avec `buyerPhoneE164`, `buyerName` et `buyerEmail` pour le pré-remplissage post-achat.

---

## 5. Parcours UI (`src/app/(storefront)/compte/**` et intégrations)

Toutes les chaînes passent par `src/i18n/fr.json` (`next-intl`) et respectent les tokens design Namp'lee (§14 : fond karité `#F7F2EA`, surfaces lin `#EDE5D8`, bordures pierre `#D9CEBD`, boutons aubergine `#3B2752`, filets fil d'or `#E8B96A`, cibles ≥ 44 px).

- **Header (`Header.tsx`)** : ajout d'un lien accessible « Compte » vers `/compte` (redirige vers `/compte/connexion` si non connecté).
- **Page Merci (`/commande/merci/[orderNumber]`)** : si le visiteur n'est pas connecté, affichage de la carte `PostPurchaseSignupCard` (« Retrouvez vos commandes et recommandez en un tap ») pré-remplie avec son nom, téléphone et email ; seul le mot de passe est à saisir.
- **Authentification** : `/compte/connexion` et `/compte/inscription` (téléphone international + mot de passe ≥ 10 car. + email optionnel).
- **Espace cliente** :
  - `/compte` : tableau de bord (bienvenue, raccourcis commandes / proches / paramètres, dernières commandes avec bouton « Recommander » en 1 tap).
  - `/compte/commandes` et `/compte/commandes/[id]` : historique complet, détail d'une commande et bouton « Recommander » redirigeant vers `/commande` (ou ouvrant le panier actualisé).
  - `/compte/proches` : carnet diaspora « Mes proches » (ajout, édition, définition par défaut, suppression ; sélection stricte parmi les zones/communes actives).
  - `/compte/parametres` : préférences marketing email/WhatsApp, bouton « Télécharger mes données (JSON) », zone de suppression confirmée par mot de passe.
- **Tunnel `/commande` (`CheckoutForm.tsx`)** : si connecté, pré-remplissage des coordonnées acheteur et bandeau « Choisir un proche enregistré » remplissant en 1 tap destinataire, téléphone `+221`, zone, commune, quartier, repère et instructions.

---

## 6. Stratégie de tests Phase 2

1. **Tests unitaires (`tests/unit/accounts-and-cart-merge.test.ts`)** :
   - `mergeCartLines` (fusion quantités, plafond `maxQtyPerLine`, déduplication, panier vide).
   - `validateCustomerPassword` (longueur < 10 refusée, mots de passe faibles/compromis refusés, mot de passe robuste accepté).
2. **Tests d'intégration (`tests/integration/customer-accounts-phase2.test.ts`)** :
   - Inscription téléphone + mot de passe avec et sans email (masquage de l'email synthétique).
   - Connexion, rate limiting `5 / 15 min` (`RATE_LIMITED`) et message générique anti-énumération.
   - Fusion du panier invité vers le panier client à la connexion.
   - **CA Phase 2 complet** : commande invitée → inscription post-achat liée → modification du prix catalogue → « Recommander » en 1 tap au **nouveau prix** avec nouveau `quoteHash`.
   - CRUD `saved_recipients`, validation `+221` + zone active, contrôle anti-IDOR entre deux clientes.
   - Consentements marketing append-only, export JSON libre-service et suppression/anonymisation vérifiée par mot de passe (conservation des montants OHADA).
3. **Test E2E Playwright (`tests/e2e/phase2-accounts.spec.ts` — `E2E-05`)** :
   - Parcours complet dans un vrai navigateur : commande invitée → création de compte post-achat depuis `/commande/merci/[orderNumber]` → commande visible dans `/compte/commandes` → ajout de « Tata Awa » dans `/compte/proches` → clic sur « Recommander » → sélection en 1 tap de « Tata Awa » sur `/commande`.

---

## 7. Bilan de vérification (2026-12-14)

- **Vérifié au vert de bout en bout :**
  - `eslint`, `tsc --noEmit`, `dependency-cruiser` (0 violation R3), `drizzle-kit check` (0 dérive).
  - Tests unitaires `tests/unit/accounts-and-cart-merge.test.ts` (**6/6 passés**).
  - Tests d'intégration PostgreSQL 17 `tests/integration/customer-accounts-phase2.test.ts` (**5/5 passés** : inscription téléphone seul sans fuite email synthétique, rate limit 5/15 min, fusion panier invité→client, CA Phase 2 Recommander au nouveau prix, carnet proches anti-IDOR, export JSON et suppression/anonymisation OHADA).
  - Test E2E Playwright `tests/e2e/phase2-accounts.spec.ts` (**`E2E-05` passé** sur Chrome).
  - Build production Next.js : routes `/compte/**` et `/commande` entre `120 kB` et `124 kB` First Load JS (`≤ 170 kB`).
