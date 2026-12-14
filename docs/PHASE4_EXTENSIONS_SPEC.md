# Namp'lee — Spécification technique et fonctionnelle de la Phase 4 (Paiements API, WhatsApp Cloud API, Yango API & Wolof)

| Champ | Valeur |
|---|---|
| Version | 1.2.0 |
| Date | 2026-12-14 |
| Statut | **Terminée et vérifiée de bout en bout (statique, unitaires, intégration PG & build prod)** |
| Référence architecture | [docs/ARCHITECTURE.md](./ARCHITECTURE.md) (§4.4, §4.5, §6.3, §7.2, §7.3, §15.4, §17 Phase 4) |

---

## 1. Principes d'extension sans réécriture du domaine

Conformément au critère d'acceptation de la Phase 4 (§17 : *« aucun changement des modules de domaine hors ajout d'adaptateurs »*) et à `ADR-004` / `ADR-008` / `ADR-009` / `ADR-017` :
- Toutes les tables nécessaires (`commerce.payments`, `commerce.payment_webhook_events`, `commerce.shipments`, `commerce.notifications`) sont déjà migrées dans `migrations/commerce/0000_initial_commerce_auth.sql`.
- Aucune migration SQL supplémentaire n'est requise.
- Les adaptateurs sont sélectionnés dynamiquement dans `src/config/container.ts` via les variables d'environnement (`PAYMENT_PROVIDERS`, `WHATSAPP_PROVIDER`, `DELIVERY_PROVIDERS`, `WOLOF_ENABLED`).

---

## 2. Paiements API (Wave Checkout & Agrégateur PayDunya — Orange Money / Wave / CB)

### 2.1 Flux d'initiation (`POST /api/payments/initiate`)
1. Contrôle CSRF (`Origin`) + vérification d'autorisation (cookie signé `namplee_order_receipt` de la commande ou session cliente propriétaire).
2. Vérification que la commande existe, n'est pas annulée/livrée et n'est pas déjà `paid`.
3. `OnlinePaymentService.initiatePayment` :
   - Crée une ligne `pending` dans `commerce.payments` (montant entier XOF calculé depuis la commande serveur — **R1 / R4**).
   - Appelle `provider.initiate(...)` (`WavePaymentProvider` ou `PaydunyaPaymentProvider`).
   - Enregistre `providerReference` et `providerCheckoutUrl` et renvoie l'URL de redirection (ou instructions).

### 2.2 Webhooks signés & idempotence (`POST /api/webhooks/payments/[provider]`)
1. Lecture du corps brut exact (`await request.text()`) indispensable à la vérification cryptographique.
2. Vérification de signature par l'adaptateur (`timingSafeEqual`) :
   - **Wave** (`src/adapters/payments/wave/index.ts`) : en-tête `Wave-Signature: t=<timestamp>,v1=<hmac_sha256>` avec fenêtre anti-rejeu de 300 s.
   - **PayDunya** (`src/adapters/payments/paydunya/index.ts`) : vérification `SHA-512(PAYDUNYA_MASTER_KEY)` sur `data.hash`.
   - Toute signature invalide est journalisée dans `commerce.payment_webhook_events` (`signature_valid = false`) et rejetée avec `403 FORBIDDEN`.
3. Déduplication idempotente sur la contrainte `UNIQUE (provider, provider_event_id)` de `commerce.payment_webhook_events` : un rejeu renvoie `200 { deduplicated: true }` sans double comptabilisation.
4. Mise à jour atomique dans une transaction SQL (`uow.run`) :
   - Mise à jour de `commerce.payments` (`status`, `succeededAt`, `providerPayload`).
   - Recalcul dérivé de `commerce.orders.payment_status` (§7.3 : `paid`, `partially_refunded`, `refunded`, `unpaid`).
   - Écriture de `commerce.order_events` (`payment_recorded`) et `commerce.outbox_events` (`payment.recorded`).
5. **Remboursements (`OnlinePaymentService.refundPayment`)** : appel `provider.refund(...)`, insertion d'une ligne `direction = 'refund'` dans `commerce.payments`, recalcul dérivé de `orders.payment_status`.

---

## 3. WhatsApp Cloud API (`src/adapters/notifications/whatsapp-cloud/`)

- Implémente le port `NotificationChannel` (`channel: 'whatsapp'`) via Meta Graph API (`POST /v21.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`).
- Modèles approuvés mappés : `order.received`, `order.confirmed`, `order.out_for_delivery`, `order.delivered`, `back_in_stock`.
- Intégré de manière optionnelle dans `OutboxProcessor` lorsque `WHATSAPP_PROVIDER=cloud_api` et que l'acheteur a activé `buyerWhatsapp = true` (opt-in respecté).
- Endpoint `GET / POST /api/webhooks/whatsapp` :
  - `GET` : vérification `hub.verify_token` / `hub.challenge`.
  - `POST` : vérification HMAC-SHA256 `X-Hub-Signature-256` (`timingSafeEqual`), traitement des réponses entrantes `"CONFIRMER <code>"` pour confirmer automatiquement la commande via `orderConfirmationService`.

---

## 4. Yango Delivery B2B API (`src/adapters/delivery/yango/`)

- Implémente `DeliveryProvider` (`code: 'yango'`, `mode: 'api'`) sur l'API Yango Cargo B2B (`claims/create`, `claims/info`, `claims/cancel`).
- Activé automatiquement dans `container.ts` lorsque `YANGO_API_KEY` est renseigné ; sinon repli transparent sur `ManualDeliveryProvider('yango')` (§17).

---

## 5. Support multilingue Wolof (`WOLOF_ENABLED`)

- Traduction complète de l'interface dans `src/i18n/wo.json` (wolof urbain dakarois naturel, avec repli profond sur `fr.json` dans `src/i18n/request.ts`, textes légaux conservés en français clair).
- Modèles de notifications validés `DEFAULT_TEMPLATES_WO` dans `src/modules/notifications/domain/template-renderer.ts`.
- Interrupteur `WOLOF_ENABLED=true` :
  - `src/i18n/request.ts` lit le cookie `namplee_locale` (`fr` | `wo`).
  - `POST /api/locale` met à jour `namplee_locale`.
  - Sélecteur discret `FR | WO` affiché dans `Header.tsx` uniquement lorsque `WOLOF_ENABLED=true` (comportement MVP inchangé lorsque `WOLOF_ENABLED=false`).

---

## 6. Bilan de vérification (2026-12-14)

- **Vérifié au vert de bout en bout :**
  - `eslint`, `tsc --noEmit`, `dependency-cruiser` (0 violation R3), `drizzle-kit check` (0 dérive).
  - `tests/unit/phase4-extensions.test.ts` (**5/5 passés** : signatures HMAC-SHA256 + anti-rejeu Wave, hash SHA-512 PayDunya, payloads templates + `X-Hub-Signature-256` WhatsApp Cloud API, courses/statuts Yango B2B API, traductions `wo.json` & templates wolof).
  - Tests d'intégration PostgreSQL 17 `tests/integration/phase4-payments-and-webhooks.test.ts` (**1/1 passé** : initiation Wave, webhook signé `→ paid`, déduplication idempotente de rejeu, rejet signature falsifiée journalisé, remboursements partiel & total).
  - Build production Next.js : endpoints `/api/payments/initiate`, `/api/webhooks/payments/[provider]`, `/api/webhooks/whatsapp`, `/api/locale` et sélecteur conditionnel `FR | WO` compilés sans hausse du budget JS storefront (`≤ 124 kB` First Load JS).
