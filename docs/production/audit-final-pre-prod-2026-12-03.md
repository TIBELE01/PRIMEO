# Audit final avant mise en production — Primeo — 3 décembre 2026

Périmètre : app.primeo.ci, api.primeo.ci, admin.primeo.ci, primeo.ci, legal.primeo.ci.
Comptes : client neuf (créé pour l'audit), pros 01 (résidence), 02 (hôtel), 03 (immobilier), 07 (restaurant), un pro neuf (inscription → KYC → validation), administrateur.
Outils : Playwright (navigateur réel, mobile 412×915 et desktop 1366 → 1920), scripts API contre la production, Firecrawl, Render, Supabase, Sentry, Brevo, OneSignal, Upstash.

Règle suivie : un point n'est marqué OK que s'il a été exécuté et vérifié pendant cet audit. Ce qui n'a pas pu être exécuté est marqué « non testé » avec la raison.

---

## A. Résumé exécutif

| Indicateur | Valeur |
|---|---|
| Score de préparation | **88 %** |
| Anomalies détectées | **10** |
| Anomalies corrigées et re-testées | **7** |
| Anomalies restantes | **3** (toutes demandent une action manuelle de votre part) |
| Verdict | **Prêt avec réserves** |

La réserve principale est la limite de connexions de Supabase, appliquée par adresse IP. Tous les utilisateurs passent par l'API, donc par une seule adresse IP. En période d'affluence :
- des connexions légitimes étaient refusées avec le message « mot de passe incorrect » ;
- des utilisateurs déjà connectés étaient déconnectés.

Le code est corrigé et déployé : l'adresse IP réelle du client est transmise à Supabase, un message 429 explicite remplace « mot de passe incorrect », et l'application ne déconnecte plus sur un 429. Pour que la limite s'applique vraiment par utilisateur, il reste une action dans Supabase et dans Render (section H, point 1).

---

## B. Détail par plateforme

### B.1 API (api.primeo.ci)

| Lot | Tests | OK | KO | Remarque |
|---|---|---|---|---|
| Authentification et sécurité (rôles, IDOR, injections, XSS, données malformées, en-têtes) | 43 | 42 | 1 | Le corps de 2 Mo est refusé en 401 (pas d'authentification) au lieu de 413. Ce n'est pas une erreur 5xx et ce n'est pas une faille. |
| Administration (API) | 30 | 30 | 0 | |
| Modération, KYC, litiges, suspension | 31 | 31 | 0 | |
| Santé `/api/health/ready` | 4 services | 4 | 0 | Base de données 95 ms, Redis 83 ms, Genius Pay 1 084 ms, Brevo 192 ms |
| Route inconnue | 1 | 1 | 0 | Corrigé : renvoyait une page HTML « Cannot GET », renvoie maintenant un 404 JSON « Ressource introuvable » |
| 20 connexions simultanées sur un même compte | 20 | 20 | 0 | Toutes en 200 après le déploiement c696a94. Mauvais mot de passe : 401 « Email ou mot de passe incorrect » |

En-têtes vérifiés sur la production : HSTS (1 an, preload), CSP stricte, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`. La documentation Swagger n'est pas publique en production.

Performance : médiane < 420 ms sur les routes critiques. Essai de charge (50 utilisateurs simultanés) : **0 erreur 5xx**, mais une médiane de 4,8 s. Ce ralentissement vient de l'offre gratuite de Render (CPU partagé, mise en veille) : voir H.2.

### B.2 Application — client
Les parcours testés par l'API (scripts) et par le navigateur (Playwright) sont détaillés en C.1 à C.3.
**Parcours Playwright de l'application connectée** (compte client, mobile 412×915) :
- Écrans parcourus : les 6 onglets (Accueil, Rechercher, Mes réservations, Messages, Mes favoris, Mon profil), les Notifications et les catégories Résidences, Hôtels et Immobilier.
- Chaque élément cliquable a été actionné : **0 erreur JavaScript, 0 erreur console, 0 API en erreur (≥ 400), 0 écran d'erreur.**
- Le script a signalé 10 éléments « sans effet ». Chacun a été vérifié : ce sont tous des faux positifs.
  - Un onglet ou un filtre déjà actif : Accueil, Rechercher, À venir, Mes réservations, Messages, Tous, Mon profil, Type : Tous.
  - Un lien qui s'ouvre dans un nouvel onglet : « Devenir professionnel » ouvre bien primeo.ci/professionnels.
  - « Ajouter un voyageur » : contrôlé à la main, le compteur passe de 1 à 2 puis à 3 voyageurs. La recherche transmet bien `minCapacity=3` à l'API, avec la ville saisie.

### B.3 Application — pros (01, 02, 03, 07 et pro neuf)
Tous les parcours métier testés par l'API sont OK : propriétés, calendrier, iCal, réservations reçues, acceptation, refus, messagerie, avis, portefeuille, statistiques, menus et commandes du restaurant.
**Parcours Playwright de l'application connectée** : comptes 01, 02, 03 et 07, un à la fois, 6 onglets chacun (Accueil, Propriétés/Établissements/Biens/Menu, Réservations ou Commandes, Statistiques, Messages, Paramètres). Chaque élément cliquable a été actionné.

| Compte | Écrans | Erreur JS | API en erreur | Console | « Sans effet » |
|---|---|---|---|---|---|
| 01 résidence | 6 | 0 | 0 | 0 | 8, tous des faux positifs |
| 02 hôtel | 6 | 0 | 0 | 2, voir ci-dessous | 8, tous des faux positifs |
| 03 immobilier | 6 | 0 | 0 | 0 | 8, tous des faux positifs |
| 07 restaurant | 6 | 0 | 0 | 0 | 10, tous des faux positifs |

Les faux positifs « sans effet » sont des onglets ou filtres déjà actifs (« Tout » pour le menu, « En attente », « Toutes »…) et le bouton « Rafraîchir le tableau de bord », qui recharge les données sans changer l'écran.

Les 2 erreurs console du compte 02 :
- **Image cassée dans une conversation.** Un message du 19/11 contenait une adresse locale `blob:https://primeo-web.onrender.com/…`, lisible uniquement sur l'appareil qui l'a envoyée. La cause était déjà corrigée : l'image est désormais envoyée sur le serveur avant le message. **Corrigé (a321f08) et vérifié en production** : l'écran de conversation n'affiche plus que les adresses publiques (https) et indique « Image non disponible » pour les anciennes adresses locales. Le message est conservé en base, rien n'a été supprimé.
- **Blocage CORS ponctuel sur `GET /api/subscriptions/me`** pendant la navigation vers « Voir le calendrier ». Il n'a pas pu être reproduit :
  - 3 essais Playwright avec le même compte et le même bouton : 200, aucune erreur ;
  - appels directs : l'en-tête `Access-Control-Allow-Origin: https://app.primeo.ci` est bien présent, y compris en réponse à la requête de pré-vérification du navigateur ;
  - journaux Render : aucune réponse 5xx ou 429 sur la période.

  Cause probable : la requête a été interrompue par le changement d'écran. À surveiller, aucune correction nécessaire.

### B.4 Dashboard admin
- 63 pages × 5 résolutions (1920×1080, 1440×900, 1366×768, tablette, mobile) : **aucune erreur JS, aucune API en erreur, aucun débordement**.
- Connexion avec double authentification : OK. Un compte client sur les routes admin reçoit 403.
- Actions testées : validation et rejet KYC, suspension et réactivation, modération (approuver, rejeter, demander des modifications, suspendre), litiges, codes promo (création sans 404), téléchargement de CV (sans 404), export CSV des journaux, envoi groupé avec historique.

### B.5 Site vitrine (primeo.ci)
- 26 pages et 42 liens parcourus. **Aucun 404 interne.** Les 5 liens « en échec » sont externes (Facebook, Instagram, TikTok, Google Maps, WhatsApp) et injoignables depuis le réseau de l'audit (erreur DNS ENOTFOUND) : leur adresse a été vérifiée, mais elle n'a pas pu être ouverte depuis l'environnement.
- SEO : `<title>` unique, meta description, `lang="fr"`, Open Graph, sitemap et robots.txt corrects.
- Formulaires (contact, newsletter, candidature, partenariat) : une saisie invalide renvoie 400, jamais 500.
- 4 cartes d'information dans chaque section concernée.
- Aucune mention publique du modèle économique (formules, boosts, publications supplémentaires).
- **Corrections apportées :**
  - Blog : les commentaires approuvés n'étaient pas affichés sur l'article. Une route `GET /api/website/blog/posts/:postId/comments` a été ajoutée.
  - Blog : un article avait un slug invalide (`'Immobilier '`). Le slug est désormais toujours normalisé, et l'article existant a été corrigé.
  - Le guide d'administration provoquait une requête CMS en 404 : corrigé.

### B.6 Site légal (legal.primeo.ci)
- 28 pages et 38 liens parcourus. **Aucun 404 interne.** Les 9 liens « en échec » sont externes (ARTCI, OAPI, CEDEAO, CCI, Brevo, Render, Supabase, Cloudinary, OneSignal) et injoignables depuis l'environnement (ENOTFOUND).
- Correction : la page 404 n'avait pas de titre `h1`. Elle en a un maintenant (accessibilité).
- Restant : 7 pages contiennent encore `[À COMPLÉTER]` (RCCM, n° ARTCI, TVA). Ces informations doivent venir de vous : voir H.4.

---

## C. Détail par flux métier

| # | Flux | Résultat | Détail |
|---|---|---|---|
| C.1 | Client hébergement : inscription → connexion → recherche → fiche → réservation (3 options) → confirmation → conversation automatique → onglet Réservations → annulation | **OK** | Les 3 options (100 %, 10 % + 90 %, 0 % + 100 % sur place) sont proposées. Un changement de dates recalcule le prix. Des dates indisponibles déclenchent des propositions d'alternatives. Le portefeuille n'est jamais débité sans le choix du client. |
| C.2 | Client restaurant : fiche → menus → commande → conversation → réservation de table | **OK** | |
| C.3 | Client immobilier : expression d'intérêt sans paiement → conversation → notification au pro | **OK** | |
| C.4 | Pro complet : inscription → OTP (lu dans l'email reçu) → KYC → validation admin → publication → modération → réservation reçue → acceptation → conversation | **OK** | Pro neuf créé pour l'audit |
| C.5 | Paiement : initiation Genius Pay → page de paiement | **OK jusqu'à la page de paiement** | Aucun paiement réel n'a été effectué (argent réel). Un webhook non signé est refusé. |
| C.6 | Abonnement | **OK** (audit du 27/11, rien de modifié depuis) | |
| C.7 | Notifications | **Partiel** | Emails reçus et vérifiés dans la boîte (OTP, réservation). Les push n'ont pas pu être vérifiées faute d'appareil physique. Par conception, aucun email « Litige ouvert » n'est envoyé au client. |

---

## D. Intégrations tierces

| Intégration | Test | Résultat | Anomalie |
|---|---|---|---|
| Genius Pay | `health/ready` + initiation | OK (1 084 ms) | — |
| Brevo | `health/ready`, 13 expéditeurs actifs, emails reçus | OK | — |
| OneSignal | Application PRIMEO présente | OK | Secret du webhook absent (Sentry NODE-76) : voir H.3 |
| Cloudinary | Images et logos servis, envoi de documents KYC | OK | — |
| Upstash Redis | Base « Primeo » active, `health/ready` 83 ms | OK | Offre gratuite (500 000 requêtes par mois) : à surveiller |
| Supabase Auth | Connexion, rafraîchissement, connexions simultanées | **Corrigé dans le code** | Limite par IP : voir H.1 |
| Sentry | Problèmes ouverts sur 24 h | OK | Seule NODE-76 est ouverte |
| Geoapify | Autocomplétion dans la recherche (parcours app) | OK | — |
| SMS (Norasend/Orange) | — | Non testé | Pas de numéro de test à disposition |

---

## E. Sécurité

| Gravité | Constat | État |
|---|---|---|
| Haute (disponibilité) | Limite Supabase par IP partagée par tous les utilisateurs : refus de connexion et déconnexions en période d'affluence | Code corrigé (c696a94). Activation manuelle requise (H.1) |
| Moyenne | Le compte super-administrateur n'a pas de double authentification activée (le compte administrateur audité l'a) | Recommandé (H.5) |
| Faible | Webhook OneSignal sans secret : les appels sont refusés, aucune exposition | H.3 |
| — | Injections, XSS, IDOR, accès aux routes admin par un client, données malformées (400), en-têtes, absence de secrets dans les réponses | OK |

---

## F. Régressions re-testées

| Régression | Statut |
|---|---|
| Formulaire mal rempli → 400 | OK |
| Création de code promo sans 404 | OK |
| Téléchargement de CV sans 404 | OK |
| Acceptation de réservation | OK |
| 3 options de paiement visibles | OK |
| Retrait minimum 1 000 FCFA | OK (refus en dessous) |
| Dates alternatives proposées | OK |
| Envoi groupé push/email + historique | OK |
| Codes de parrainage courts | OK |
| Litiges : bons modèles d'email | OK |
| Messages d'erreur en français | OK (y compris le nouveau 404 JSON) |
| Sentry NODE-1W / NODE-1X | Clos, non réapparus |
| Crash removeChild, rating.toFixed, visite 3D | Aucune erreur JS relevée sur les parcours de l'app |
| Boosts dans la recherche, statistiques pro, récompense de parrainage | OK (lot pros) |
| Push via Expo | Non vérifiable sans appareil |

---

## G. Anomalies restantes

| # | Description | Cause | Priorité | Action |
|---|---|---|---|---|
| G.1 | Limite Supabase appliquée par IP du serveur | Configuration Supabase | Haute | Manuelle (H.1) |
| G.2 | Lenteur sous charge (médiane 4,8 s à 50 utilisateurs) | Offre gratuite de Render | Haute | Manuelle (H.2) |
| G.3 | Mentions légales incomplètes (`[À COMPLÉTER]` sur 7 pages) | Informations administratives manquantes | Moyenne | Manuelle (H.4) |

---

## H. Actions manuelles nécessaires

1. **Supabase**
   - Créer une clé secrète (Project Settings > API Keys, clé `sb_secret_…`) et l'ajouter dans Render, service API, sous le nom `SUPABASE_SECRET_KEY`.
   - Activer « IP Address Forwarding » (Authentication > Rate Limits).
   - Relever les limites « sign-in » et « token refresh ».
   - Sans la clé, le code continue de fonctionner comme avant : rien n'est cassé.
2. **Render** : passer l'API (`primeo-api`) et `primeo-admin` sur une offre payante. L'offre gratuite met le service en veille (30 à 50 s au premier appel) et ralentit fortement sous charge.
3. **OneSignal** : ajouter `ONESIGNAL_WEBHOOK_SECRET` dans Render. Cela ferme Sentry NODE-76.
4. **Mentions légales** : fournir le RCCM, le n° ARTCI et le n° de TVA pour remplacer `[À COMPLÉTER]`.
5. **Double authentification** du super-administrateur : vérifier qu'elle est activée.
6. **Applications natives** : régénérer les builds iOS et Android pour embarquer la correction « pas de déconnexion sur 429 ».
7. **GA4** : aucune balise Google Analytics détectée sur les sites publics. À ajouter si vous voulez des statistiques d'audience.
8. **Données de contrôle**, à supprimer seulement avec votre accord :
   - les 14 annonces archivées « Annonce de contrôle modifiée » ;
   - les comptes d'audit `support.primeo+final3@…` et `support.primeo+pro3@…`.
9. Documentation : remplacer les illustrations par de vraies captures d'écran.

---

## I. Recommandations

- **Avant l'ouverture :** H.1, H.2 et H.3, puis une connexion test depuis l'application.
- **Après l'ouverture :**
  - surveiller Sentry (alerte sur les nouvelles erreurs) ;
  - surveiller les journaux Supabase Auth (codes 429) ;
  - surveiller le quota Upstash (500 000 requêtes par mois en offre gratuite).
- **À surveiller :**
  - délai de Genius Pay (environ 1 s) ;
  - délivrabilité Brevo ;
  - premiers paiements réels de bout en bout (webhook → facture → email).

---

## J. Conclusion

**Prêt pour la production : avec réserves.** Les fonctionnalités sont opérationnelles et aucune faille de sécurité exploitable n'a été trouvée. Les réserves portent sur la tenue en charge (Supabase et Render), qui se règle dans les tableaux de bord, sans nouveau code.

Actions prioritaires :
1. Supabase : clé secrète dans Render, transfert d'IP activé, limites relevées.
2. Render : passer l'API et l'admin sur une offre payante.
3. Render : ajouter `ONESIGNAL_WEBHOOK_SECRET`.
4. Compléter les mentions légales (RCCM, ARTCI, TVA).
5. Régénérer les applications natives.

### Commits de cet audit
- `632a6f8` — API : route inconnue → 404 JSON en français
- `e31d020` — Blog : commentaires approuvés affichés, slug normalisé ; guide admin sans 404 CMS
- `d71bba4` — Site légal : `h1` sur la page 404
- `c696a94` — Auth : transmission de l'IP à Supabase, 429 explicite, pas de déconnexion de l'app sur 429
- `a321f08` — Messagerie : « Image non disponible » au lieu d'une image cassée pour une adresse non publique
