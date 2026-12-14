# Namp'lee — Plan d'action « Vie réelle » (équipe Namp'lee)

Ce document recense **tout ce qui relève de démarches humaines, juridiques, commerciales ou créatives** à mener en parallèle du développement technique.

Tout ce qui est automatisable (pages légales dynamiques, reçus vs factures selon le NINEA, registre des consentements, blocage des produits incomplets, filtrage des allégations interdites, gestion ACID des stocks) est **directement implémenté dans le code** (Phase 1 terminée et vérifiée — voir [docs/PHASE1_MVP_SPEC_ET_BILAN.md](./PHASE1_MVP_SPEC_ET_BILAN.md)). Aucune des tâches ci-dessous ne bloque le développement technique, mais les éléments marqués **[Avant ouverture publique]** doivent être réglés avant de lancer les ventes publiques.

### Repères d'accès rapides pour l'équipe Namp'lee
- **Back-office quotidien « Atelier » (téléphone & ordinateur) :** `/admin/atelier`
  - Commandes du jour & appels destinataires : `/admin/atelier/commandes` (nouvelle commande téléphone/WhatsApp : `/admin/atelier/commandes/nouvelle`)
  - Fabrications & ajustements de stock : `/admin/atelier/stock`
  - Caisse livreurs & remises d'espèces/Mobile Money : `/admin/atelier/caisse`
- **Administration Catalogue, Zones, Légal & Réglages (Payload CMS) :** `/admin` (un lien direct vers l'Atelier est affiché en haut du tableau de bord).

---

## 1. Sécurité immédiate (Urgent)

- [ ] **Révoquer les 3 clés API Gemini** présentes dans l'ancien prototype `namplee/namplee_agent/.env` depuis Google AI Studio (`aistudio.google.com`). Ne plus jamais réutiliser ces clés ni pratiquer de rotation de clés gratuites.

---

## 2. Démarches juridiques et réglementaires au Sénégal

> Ce guide est une check-list opérationnelle, pas un avis juridique. Faites valider les textes finaux par un juriste et un comptable sénégalais.

- [ ] **[Avant ouverture publique] Agence sénégalaise de Réglementation Pharmaceutique (ARP — `arp.sn`)**
  - Se rapprocher de la Direction de l'Homologation pour connaître le régime applicable aux chantillys cosmétiques artisanales (lignes directrices UEMOA / agrément de l'atelier).
  - **Où renseigner dans l'admin :** `Réglages → Profil d'entreprise (business_profile) → arp_reference`.
- [ ] **[Avant ouverture publique] Commission de Protection des Données Personnelles (CDP — `cdp.sn`, Loi 2008-12)**
  - Déposer la déclaration de traitement des données personnelles (gestion clientes, commandes, livraisons), en incluant la mention d'hébergement cloud hors Sénégal (Union européenne : Neon, Cloud Run, Cloudflare).
  - **Où renseigner dans l'admin :** `business_profile → cdp_declaration_ref`.
- [ ] **[Avant ouverture publique] Textes légaux (CGV, Politique de confidentialité, Livraison & Retours)**
  - Faire relire et valider les textes finaux (dont le délai de retour de 7 jours sur produit non ouvert et les horaires lundi–samedi 8 h–20 h).
  - Renseigner le nom du responsable légal et les coordonnées complètes.
  - **Où renseigner dans l'admin :** collection `legal_documents` (publier la version `1.0.0`) et `business_profile → responsible_person_name`.
- [ ] **[Évolution future — Non bloquant au lancement] Formalisation (RCCM / NINEA / Régime fiscal)**
  - Tant que l'entreprise reste en gestion personnelle (`individual_unregistered`), le site émet uniquement des **reçus de commande** (`REC-...`) et interdit techniquement toute facture.
  - Dès obtention du RCCM et du NINEA (+ choix du régime fiscal : CGU ou TVA 18 %), renseigner `legal_status`, `legal_name`, `rccm`, `ninea`, `tax_regime`, `vat_registered`, `effective_from` dans `business_profile`. La bascule vers les **factures** (`FAC-...`) est immédiate et sans aucune modification de code.

---

## 3. Fiches produits et conformité cosmétique

Les produits sont pré-chargés en **`draft` (brouillon)** afin qu'aucune fiche incomplète ne soit publiée par erreur. Pour passer chaque produit en **`active` (publié)** dans l'admin :

- [ ] **Liste complète des 8 huiles + ordre INCI**
  - Saisir les **4 huiles manquantes** de la Chantilly aux 8 huiles (en plus de coco, argan, nigelle et carapa) et ordonner la composition complète dans l'ordre décroissant de concentration.
  - **Où renseigner :** collection `ingredients`, puis `products → composition` et cocher `composition_complete`.
- [ ] **Quantités nettes et PAO**
  - Mesurer et saisir le poids ou volume net exact de chaque pot (`g` ou `ml`) et la durée d'utilisation après ouverture (PAO, ex. 6 ou 12 mois).
  - **Où renseigner :** `product_variants → net_quantity` & `unit`, et `production_batches → pao_months`.
- [ ] **Chantilly parfumée au houd (Nouveauté)**
  - Décider du prix en F CFA, du format et du packaging.
  - **Où renseigner :** `product_variants` (créer la variante active).
- [ ] **Huile de coco vierge (ancien prototype)**
  - Confirmer si elle est commercialisée (compléter sa fiche) ou la passer en `archived`.
- [ ] **Certificats « bio » (optionnel)**
  - Si vous souhaitez afficher la mention « bio » sur un ingrédient, téléverser le certificat fournisseur correspondant. Sans certificat, le site affiche automatiquement « pur » / « naturel » (`BR-CAT-04`).
  - **Où renseigner :** `ingredients → organic_certified` + `certificate`.
- [ ] **Validation des formulations par la fondatrice**
  - Valider la reformulation cosmétique sur les cors : *« Aide à adoucir les zones rugueuses comme les cors et les talons »* (la formulation « effacer les cors » est risquée sur le plan réglementaire, et « soulage la fatigue » est retirée).
  - Valider le conseil de conservation face à la chaleur (le karité fouetté se ramollit par forte chaleur).

---

## 4. Logistique, zones et encaissement manuel

- [ ] **Tarifs et délais des zones hors Dakar ville**
  - Dakar ville (`DKR`) est déjà configurée à `1 000 F CFA`, offerte dès `10 000 F CFA`, délai `24–48 h`.
  - Définir les frais, seuils de gratuité éventuels et délais pour :
    - **Banlieue** (`BAN` : Pikine, Guédiawaye, Keur Massar) ;
    - **Rufisque & Diamniadio** (`RUF`) ;
    - **Thiès** (`THS`).
  - **Où renseigner :** collection `delivery_zones` (activer chaque zone une fois remplie).
- [ ] **Livreurs internes**
  - Saisir le nom et le numéro `+221` de chaque livreur interne.
  - **Où renseigner :** collection `couriers`.
- [ ] **Numéro WhatsApp principal et numéros marchands Wave / Orange Money**
  - Choisir le numéro principal parmi `+221 76 021 00 00` et `+221 78 192 71 71` pour le bouton « Confirmer sur WhatsApp ».
  - **Où renseigner :** `shop_settings → whatsapp_numbers`.

---

## 5. Identité visuelle, contenus et comptes cloud

- [ ] **Logo vectoriel SVG** : fournir le fichier SVG du nouveau logo avec les lettres **« lee » réellement ajourées (transparentes)**, ainsi que la signature manuscrite de la fondatrice sur papier blanc (pour numérisation SVG).
- [ ] **Shooting photo réel** : photographier les pots en lumière naturelle sur fond lin/pierre clair (packshot 4:5, macro texture fouettée, nature morte ingrédients, application sur peau réelle, photo atelier) — voir §14.7 de `docs/ARCHITECTURE.md`.
- [ ] **Typographie** : décider de l'achat éventuel des licences web *Reckless Neue* & *Haffer* (Displaay). En attendant, le site utilise les polices libres *Fraunces* et *Albert Sans* via variables CSS interchangeables.
- [ ] **Nom de domaine et comptes cloud (avant mise en ligne staging/prod)** :
  - Nom de domaine (`.sn` ou `.com`) ;
  - **Cloudflare** (DNS, CDN PoP Dakar, WAF, Turnstile, Access sur `/admin`, R2) ;
  - **Neon** (PostgreSQL 17, région Europe) ;
  - **Google Cloud** (Cloud Run `europe-west1` + Secret Manager + Cloud Scheduler) ;
  - **Resend** (emails transactionnels) et **Sentry** (erreurs) ;
  - **Google AI Studio / Cloud (offre payante)** : une clé API unique pour **`gemini-3.1-flash-lite`** (Phase 3).
- [ ] **Répétition familiale avant lancement** : traiter 3 commandes de test de bout en bout (pour soi, pour un proche, annulée) depuis un téléphone dans l'admin « Atelier » (`/admin/atelier`, `/admin/atelier/stock`, `/admin/atelier/caisse`), et tester la création d'un produit/stock depuis `/admin` + `/admin/atelier/stock`.
