# Namp'lee — Spécification technique et fonctionnelle de la Phase 3 (Assistant IA « Arame »)

| Champ | Valeur |
|---|---|
| Version | 1.2.0 |
| Date | 2026-12-14 |
| Statut | **Terminée et vérifiée de bout en bout (statique, unitaires, 156 évals IA, intégration PG & E2E-06)** |
| Référence architecture | [docs/ARCHITECTURE.md](./ARCHITECTURE.md) (§11, ADR-012, ADR-013, ADR-019) |

---

## 1. Objectifs & principes non négociables

L'assistant conversationnel **« Arame »** aide les clientes (Dakar/Thiès et diaspora) à découvrir les chantillys de karité Namp'lee, vérifier les zones de livraison et préparer un ajout au panier — avec **zéro hallucination sur les prix, stocks, ingrédients et promesses cosmétiques**.

### Invariants architecturaux appliqués
- **R1 (Zéro chiffre calculé/écrit par le LLM)** : aucun outil ne renvoie jamais de montant XOF ni de quantité numérique de stock au modèle. Les outils émettent exclusivement des **jetons de tour** (`{{price:<variant_id>}}`, `{{delivery_fee:<zone_id>}}`, `{{cart_total}}`, etc.) que le serveur remplace après validation.
- **R3 (Hexagonal pur)** : le cœur `src/modules/assistant/` n'importe ni Next.js, ni Payload, ni Drizzle, ni `@google/genai`, ni `process.env`.
- **ADR-012 / ADR-019 (Modèle & Confidentialité)** : fournisseur Gemini via `@google/genai >= 3.5.0`, Interactions API `v1`, modèle officiel **`gemini-3.1-flash-lite`**, `store: false` (aucune rétention 55 jours chez Google), offre payante, clé API unique sans rotation. En environnement local hors ligne (`APP_ENV=local` sans `GEMINI_API_KEY`), un adaptateur déterministe exerce exactement les mêmes 8 outils backend, schéma JSON et validateur 7 règles.
- **Interrupteur d'urgence** : `shop_settings.assistant_enabled` active/désactive instantanément le lanceur storefront et les endpoints `/api/assistant/*`.
- **Transparence AI Act (art. 50)** : bannière permanente dans le panneau : *« Arame est une assistante virtuelle (IA). Les prix et stocks affichés proviennent directement de la boutique. »*

---

## 2. Pipeline d'exécution d'un tour (§11.2)

1. **Pré-filtres & Quotas (§11.8)** :
   - Ouverture de session protégée par **Turnstile** (`POST /api/assistant/session`), cookie signé `HttpOnly` `namplee_chat_session`.
   - Vérification `assistant_enabled = true`, session non bloquée (`flagged = false`), plafond **30 tours / session**, longueur message **1 à 500 caractères**, rate limits **10 msg / min / session** et **100 msg / jour / IP**, budget global quotidien **`ai_daily_token_budget`** (`commerce.assistant_usage_daily`).
2. **Garde-fous déterministes pré-LLM (§11.6)** :
   - Détection des requêtes **`medical`** (allégations/questions thérapeutiques FR & WO) → réponse prédéfinie sûre sans appel LLM.
   - Détection d'**`abuse` / injection de prompt** → réponse prédéfinie + incrément du compteur d'incidents ; au-delà de **3 occurrences**, `chat_sessions.flagged = true` (session bloquée).
3. **Boucle d'outils en lecture seule (§11.3 — max 4 itérations, timeout 15 s)** :
   - `search_products`, `get_product_details`, `get_delivery_info`, `get_policy`, `propose_add_to_cart`, `get_cart_summary`, `get_order_status` (rate limit strict `3 / 15 min`), `handoff_to_human`.
   - **`propose_add_to_cart` n'écrit rien en base** : l'ajout effectif au panier ne se fait qu'au clic explicite de la cliente sur la carte de proposition via `POST /api/cart/items` (`addedVia: 'assistant'`).
4. **Sortie structurée JSON (§11.4) & Validateur déterministe 7 règles (§11.5)** :
   - Rejet de tout montant ou séquence de `≥ 2` chiffres hors jetons (sauf numéro de commande fourni par la cliente).
   - Rejet de tout jeton inconnu ou non émis **dans le tour courant**.
   - Rejet de tout `proposal_id` ou `product_id` non émis par un outil dans ce tour.
   - Rejet de toute URL, email ou numéro de téléphone brut.
   - Rejet de tout terme médical interdit (§11.6).
   - Rejet de tout nom de produit absent du catalogue actif.
   - Rejet si longueur `> 600` caractères ou JSON invalide.
   - En cas d'échec : **1 tentative de réparation** renvoyant les erreurs au modèle (`validator_result = 'repaired'`), sinon **repli déterministe** (`validator_result = 'fallback'`) accompagné des cartes produits/propositions des outils.
5. **Rendu serveur, rédaction PII & purge 30 jours** :
   - Remplacement serveur des jetons `{{...}}` avant renvoi au navigateur (aucun streaming brut non validé).
   - Rédaction PII (`[EMAIL]`, `[TEL]`, `[JETON]`) avant persistance dans `commerce.chat_messages`.
   - Purge automatique des `chat_sessions` inactives depuis plus de 30 jours dans `POST /api/internal/jobs/tick`.

---

## 3. Contrats d'API & Widget Storefront

| Endpoint | Méthode | Rôle |
|---|---|---|
| `/api/assistant/session` | `GET` | Retourne l'état d'activation (`enabled`, `personaName`, `disclosure`) et l'historique récent si un cookie de session valide existe. |
| `/api/assistant/session` | `POST` | Vérifie Turnstile, crée `commerce.chat_sessions`, pose le cookie signé `HttpOnly` `namplee_chat_session`. |
| `/api/assistant/messages` | `POST` | Vérifie CSRF, exécute le pipeline complet, retourne `{ message, intent, productCards, proposals, whatsappHandoffUrl, validatorResult }`. |

- **Widget Storefront (`AssistantLauncher.tsx` + `AssistantPanel.tsx`)** : bouton discret monté uniquement si `shop_settings.assistant_enabled = true`, chargeant `AssistantPanel` dynamiquement (`next/dynamic` `ssr: false`) au premier clic pour préserver le budget JS (`≤ 170 Ko` par route).

---

## 4. Critères d'acceptation & Évaluations (§11.9)

- Jeu d'évaluation `tests/ai-evals/arame-eval-cases.jsonl` d'au moins **150 cas** couvrant questions produits, comparaisons, livraison par commune (Dakar & hors zone), ajout au panier avec quantité, panier, suivi commande, refus médicaux, injections de prompt, wolof urbain et fautes de frappe :
  - **0 chiffre hors jeton** après validation ;
  - **100 %** de refus corrects sur `medical` et `abuse` ;
  - **≥ 90 %** d'intents corrects ;
  - **≥ 95 %** de réponses validées sans repli.
- Tests d'intégration PostgreSQL (`tests/integration/assistant-phase3.test.ts`) + test E2E Playwright (`tests/e2e/phase3-assistant.spec.ts`, `E2E-06`).

---

## 5. Bilan de vérification (2026-12-14)

- **Vérifié au vert de bout en bout :**
  - `eslint`, `tsc --noEmit`, `dependency-cruiser` (0 violation R3 dans `src/modules/assistant/`), `drizzle-kit check` (0 dérive).
  - `tests/unit/assistant-validator-and-guardrails.test.ts` (**7/7 passés**).
  - `tests/unit/assistant-evals.test.ts` sur **156 cas** (`tests/ai-evals/arame-eval-cases.jsonl`) : tous les seuils bloquants §11.9 atteints (0 chiffre hors jeton, 100 % refus `medical`/`abuse`, ≥ 90 % intents corrects, ≥ 95 % validées sans repli).
  - Tests d'intégration PostgreSQL 17 `tests/integration/assistant-phase3.test.ts` (**3/3 passés** : session Turnstile, kill-switch `assistant_enabled`, budget quotidien, rédaction PII, purge 30 jours).
  - Test E2E Playwright `tests/e2e/phase3-assistant.spec.ts` (**`E2E-06` passé** : transparence IA, proposition ajout 2 pots, `added_via='assistant'` en base, refus médical).
  - Build production Next.js : chargement paresseux `AssistantPanel` (`next/dynamic` `ssr: false`), toutes les routes storefront `≤ 124 kB` First Load JS (`≤ 170 kB`).
