\# RÈGLE ABSOLUE : PHASE D'AUDIT ET D'ARCHITECTURE UNIQUEMENT

\*\*INTERDICTION STRICTE d'écrire du code, de créer des fichiers ou d'initialiser un projet pour l'instant.\*\*

Ton unique livrable pour ce tour est un document d'architecture technique (RFC) solide, argumenté et prêt à être challengé. Je validerai le plan avant toute implémentation.



\---



\## 1. Contexte et Identité du Projet

Je veux concevoir une plateforme e-commerce complète et évolutive pour \*\*Namplee\*\*, une marque sénégalaise de cosmétiques artisanaux bio (beurre de karité fouetté, huiles végétales).

\* \*\*Identité de marque :\*\* "Namplee" signifie "petite fille" dans une langue sénégalaise. L'univers visuel et l'UX doivent être chaleureux, organiques, haut de gamme et humains.

\* \*\*Contrainte design majeure :\*\* L'interface ne doit en aucun cas ressembler à un template généré par IA (pas de dégradés néon, pas de layouts génériques, pas de typographie par défaut). Propose une vraie direction artistique (système typographique, palette, hiérarchie visuelle) inspirée des meilleurs standards e-commerce indépendants/cosmétiques.

\* \*\*Contexte géographique et usage :\*\* Clientèle majoritairement au Sénégal (et diaspora). Le site doit être conçu \*\*Mobile-First\*\*, performant sur des connexions mobiles variables, et pensé pour des taux de conversion élevés.



\## 2. Exigences Fonctionnelles (MVP)

1\. \*\*Boutique en ligne (Storefront) :\*\*

&#x20;  \* Catalogue produits riche (descriptions, ingrédients, bienfaits, galerie photos).

&#x20;  \* Gestion intelligente des ruptures de stock : un produit à stock 0 reste connu en base, mais est automatiquement déclassé (jamais en première ligne) avec un état clair ("Rupture" / alerte retour en stock).

&#x20;  \* Parcours d'achat fluide et rapide.

2\. \*\*Back-Office / Interface d'Administration (Simple \& Robuste) :\*\*

&#x20;  \* Utilisable par des profils non-techniques (ma mère, ma fratrie et moi) depuis un téléphone ou un ordinateur.

&#x20;  \* Ajout/modification facile de nouveaux produits (prix, photos, descriptions).

&#x20;  \* Mise à jour rapide des stocks lors des nouvelles fabrications.

&#x20;  \* Décrémentation automatique et transactionnelle (ACID) des stocks lors des commandes pour éviter les ventes hors stock (race conditions).

&#x20;  \* Tableau de bord de suivi des commandes.

3\. \*\*Assistant IA intégré (Service client \& Aide à la vente) :\*\*

&#x20;  \* Petit assistant conversationnel intégré au site pour renseigner sur les produits et aider à la prise de commande (extraction d'intention, produit, quantité).

&#x20;  \* \*\*Exigence critique :\*\* Zéro hallucination, strictement borné au catalogue et aux données réelles de la base (stock, prix, ingrédients). Ne doit jamais sortir de son contexte.



\## 3. Extensibilité (À prévoir dans l'architecture dès le jour 1, sans forcément tout coder au MVP)

L'architecture (modèle de données, découplage des services, API) doit être prête pour brancher proprement les modules suivants par la suite :

\* \*\*Paiements locaux et internationaux :\*\* Intégration future d'Orange Money (et idéalement Wave / CB via agrégateur type PayDunya, CinetPay ou équivalent).

\* \*\*Notifications automatisées :\*\* Confirmations de commande et suivi de livraison via WhatsApp Business API et Email.

\* \*\*Support multilingue :\*\* Français et Wolof (architecture i18n propre dès le départ, y compris pour l'assistant IA).



\## 4. Exigences Non-Fonctionnelles (Standards d'Ingénierie)

\* \*\*Sécurité :\*\* Authentification admin robuste, protection contre les failles classiques (OWASP Top 10 : injections, XSS, CSRF, rate limiting sur l'API et le chatbot, validation stricte des entrées, gestion des secrets).

\* \*\*Performance \& SEO :\*\* Temps de chargement optimal, optimisation des images, SEO technique e-commerce (métadonnées, données structurées).

\* \*\*Déploiement \& Coûts :\*\* Architecture facilement déployable, maintenable par un développeur, avec une estimation réaliste des coûts d'hébergement (privilégier des solutions scalables avec des tiers gratuits ou très abordables au démarrage).



\## 5. Références et Données Fournies

\* \*\*Ancien projet :\*\* Tu peux consulter rapidement `@\[namplee/namplee\_agent]` uniquement pour comprendre le contexte métier existant et la roadmap initiale. \*\*Ne reprends pas son architecture\*\* : c'était un simple prototype de chatbot, sans rapport avec l'envergure actuelle.

\* \*\*Exemples de produits :\*\*

&#x20; \* \*Produit 1 :\* Pur karité bio fouetté, allégé et mélangé avec du beurre de cacao brut et de l'huile de coco vierge pressée à froid. Idéal pour hydrater la peau.

&#x20; \* \*Produit 2 :\* Pur karité bio fouetté, allégé et mélangé avec 8 huiles végétales (coco vierge pressée à froid, argan du Maroc, nigelle, carapa, etc.). Idéal pour hydrater la peau et effacer les imperfections (ex. cors).

\* \*\*Visuels :\*\* Voir les images jointes pour t'imprégner de l'esthétique des produits.



\---



\## 6. Ta Mission (Livrable Attendu)

Je ne t'impose \*\*aucune technologie\*\*. Fais un vrai travail d'architecte logiciel : recherche et compare les standards actuels de l'industrie pour ce cas précis, puis produis un plan structuré contenant :

1\. \*\*Choix de la Stack Technique (justifiés) :\*\* Frontend, Backend, Base de données, Stockage médias, Authentification, Hébergement, et stack pour l'Assistant IA (RAG / Function Calling / Guardrails). Pour chaque brique, explique \*pourquoi\* ce choix plutôt que les alternatives.

2\. \*\*Architecture Logicielle \& Schéma de Base de Données :\*\* Modèle relationnel détaillé (tables, relations, contraintes d'intégrité, gestion des stocks et préparation pour i18n/paiements).

3\. \*\*Architecture Sécurité \& Fiabilité :\*\* Mesures concrètes (gestion des transactions de stock, sécurisation du back-office, protection contre l'abus de l'API IA).

4\. \*\*Direction UX/UI Anti-IA :\*\* Principes d'ergonomie, typographie, structure des pages clés et stratégie Mobile-First.

5\. \*\*Roadmap d'Implémentation par Phases :\*\* Découpage clair (Phase 1 : Fondations \& DB, Phase 2 : Storefront \& Admin, Phase 3 : Assistant IA, Phase 4 : Paiements/WhatsApp/Wolof).



Attends ma validation explicite de ce plan avant de toucher au moindre fichier.

