# Audit complet n° 2 avant mise en production — Primeo — 4 décembre 2026

Périmètre : app.primeo.ci (client + pros), api.primeo.ci, admin.primeo.ci, primeo.ci, legal.primeo.ci.
Comptes : client `+final3`, pros 01 / 02 / 03 / 07, administrateur avec double authentification.
Méthode : tests réels en production (Playwright, appels API directs, Firecrawl depuis l'extérieur), lecture du code pour chaque anomalie, correction, déploiement, puis nouveau test.

Cet audit complète celui du 3 décembre (`audit-final-pre-prod-2026-12-03.md`). Différence principale : **chaque route de l'API, chaque écran de l'application et chaque page de l'admin** a été testé, et non plus seulement les parcours principaux.

---

## A. Résumé exécutif

| Indicateur | Résultat |
|---|---|
| Routes API inventoriées | 525 |
| Appels de lecture testés (215 routes × 7 rôles : anonyme, client, 4 pros, admin) | 1 505 — **0 erreur serveur (5xx)** |
| Appels d'écriture testés (identifiants inexistants, corps vides ou invalides) | 570 + 56 de contrôle après correctif |
| Écrans de l'application visités | 169 (45 client, 124 pour les 4 comptes pros) |
| Pages admin visitées | 77 (71 pages + 6 fiches détaillées) à 5 résolutions |
| Pages publiques explorées | 54 (vitrine + légal), 70 liens vérifiés |
| Tests automatisés | backend 1 096 / 1 096, mobile 180 / 180 |
| Anomalies trouvées | **10**, dont **9 corrigées et vérifiées en production** |
| Anomalie restante (décision à prendre) | 1 (modèles d'email de l'admin non utilisés à l'envoi) |

**Verdict : prêt pour la production, avec réserves.** Les réserves sont les mêmes qu'au premier audit (configuration Supabase, offres Render, secrets de webhooks, mentions légales). Elles se règlent dans les tableaux de bord, sans nouveau code (voir H).

---

## B. Détail par plateforme

### B.1 API (api.primeo.ci)

- **Contrôle d'accès :** aucune fuite sur les 1 505 lectures.
  - Un client ou un pro ne lit jamais les données d'un autre.
  - Les routes admin refusent tous les rôles non admin.
  - `/admin/auth/me` ne renvoie que l'appelant.
  - `/products/boost` et `/products/subscriptions` sont réservés à l'admin.
- **Erreurs attendues bien formées :** 400 / 404 / 410 en français. Exemples :
  - facture demandée avant confirmation ;
  - disponibilité demandée sans dates ;
  - page CMS inconnue ;
  - lien de renouvellement expiré.
- **Corrigé — réordonnancements du CMS :** les 14 routes répondaient 500 à un corps invalide. Elles répondent maintenant 400, vérifié sur 56 appels / 56.
- **Corrigé — sections de la page Produits** (intro, boost, publicité) : un corps incomplet ou mal typé donnait une erreur 500. Il donne maintenant 400 avec un message clair.
- **Corrigé — payload brut de Genius Pay :** il était renvoyé au pro dans `/subscriptions/invoices` et `/payments/transactions`. Il est retiré (vérifié). Aucune interface ne l'utilisait.
- **Corrigé — fausses alertes Sentry :** les données mal formées (déjà renvoyées en 400 aux utilisateurs) remontaient dans Sentry comme des pannes. Les erreurs Prisma sont maintenant converties avant Sentry. Les vraies pannes de base (500 / 503) restent signalées.
- **Performance :**
  - `/messages/conversations` passe de 2,4 s à **0,4 s** (requête groupée au lieu d'un comptage par conversation), mesuré 3 fois.
  - `/health/ready` répond en 1,2 s, dont 0,7 s pour la vérification Genius Pay.

### B.2 Application — client (45 écrans)

- Écrans parcourus un par un :
  - accueil, 4 catégories, secteurs ;
  - 6 fiches de biens ;
  - menu restaurant, réservation de table, panier, suivi de commande ;
  - réservation, confirmation, mes réservations, détail ;
  - avis, messagerie, litiges ;
  - favoris, portefeuille, parrainage, profil, support, notifications.
- Aucune erreur JavaScript ni erreur API, à une exception près : l'écran de détail d'un ticket support, ouvert sans identifiant, appelait `/support/`. Il affiche maintenant directement le message d'erreur (corrigé).

### B.3 Application — pros 01, 02, 03 et 07 (124 écrans)

- Écrans parcourus : tableau de bord, propriétés, calendrier, réservations, statistiques, messagerie, paramètres, KYC, abonnement, publications supplémentaires, boosts, retraits, support.
- **Corrigé et vérifié en production — écran « Abonnements » :**
  - les dates des factures s'affichaient `NaN/NaN/NaN` ;
  - les statuts étaient faux : une facture payée apparaissait « En attente » ;
  - l'historique des transactions restait **toujours vide**, car la réponse paginée de l'API n'était pas lue ;
  - les types étaient en anglais (`boost_purchase`).

  L'écran affiche maintenant les vraies dates, « Payée / En attente / Échouée », les achats en sortie (−) et les libellés « Boost » et « Abonnement ».
- « Annonce introuvable (identifiant manquant) » : ce message s'affiche quand l'écran de gestion d'annonce est ouvert sans annonce. C'est le comportement prévu, pas une anomalie.

### B.4 Dashboard admin (77 pages)

- 71 pages et 6 fiches détaillées (utilisateur, réservation, litige, journal, bien, ticket) : contenu correct, aucune erreur, aucun débordement à 1920, 1440, 1366, 1024 et 768 px.
- **Faux positif écarté :** dans le navigateur de l'environnement de test, les fiches `/…/[id]` ne se chargeaient pas (fichier JavaScript en 404). Depuis l'extérieur, le même fichier est servi correctement (vérifié avec Firecrawl : 200, contenu JavaScript), et le même build est servi partout. Le problème vient du proxy de l'environnement de test, pas de la production. Les fiches ont été testées en contournant ce proxy : elles fonctionnent.
- **Corrigé — modèles d'email :**
  - un nom de modèle inconnu était accepté : il est maintenant refusé en 404 ;
  - un objet ou un contenu vide est refusé en 400 ;
  - une liste de variables invalide a désormais son propre message.
- Un bandeau sur la page des modèles d'email explique que les envois utilisent les modèles Brevo (voir G.1).

### B.5 Site vitrine (primeo.ci)

- Pages explorées : 54 pages vitrine et légales au total, avec titre, description, canonical, image de partage, un seul `h1`, textes alternatifs et absence de défilement horizontal.
- **Modèle économique :** aucun prix d'abonnement, de boost ou de publication supplémentaire n'est visible. Les seules occurrences sont le verbe « boostez votre visibilité », « Africa Business+ » (un média cité) et « Vision stratégique & Business » (un intitulé de poste).
- « test » apparaît seulement dans des contextes légitimes : test technique d'un recrutement, sandbox API pour les partenaires, plan de reprise « testé ».
- Liens externes (Facebook, Instagram, TikTok, WhatsApp, Google Maps) : non joignables **depuis l'environnement de test**, car son proxy bloque ces sites. Leur adresse est correcte. À vérifier une fois à la main depuis un téléphone (H.9).

### B.6 Site légal (legal.primeo.ci)

- Toutes les pages répondent en 200, avec un seul `h1`, et sans erreur JavaScript.
- Les liens vers les organismes (ARTCI, CCI, OAPI, CEDEAO) et les sous-traitants (Render, Supabase, Cloudinary, Brevo, OneSignal) n'ont pas pu être vérifiés depuis l'environnement de test, à cause du même blocage du proxy.
- Les mentions `[À COMPLÉTER]` relevées au premier audit restent présentes (H.4).

---

## C. Détail par flux métier

| Flux | Vérification | Résultat |
|---|---|---|
| Inscription / connexion / déconnexion / rafraîchissement | API + app, 5 comptes | OK |
| Recherche, catégories, fiches, carte | App client | OK |
| Réservation hébergement → confirmation → facture | App + API | OK (facture refusée avant confirmation : prévu) |
| Restaurant : menu, table, commande, suivi | App client | OK |
| Messagerie | App + API, temps de chargement | OK, 0,4 s |
| Avis, litiges, support | App client + pros | OK (ticket sans identifiant corrigé) |
| Portefeuille, parrainage, retraits | App + API | OK |
| Abonnement pro, boosts, publications supplémentaires | App pros + API | **Corrigé** (affichage de l'historique) |
| KYC | App pros + admin | OK |
| Administration : utilisateurs, biens, réservations, litiges, journaux, support, CMS, emails | Admin + API | OK après correctifs CMS |
| Newsletter → Brevo | API | OK |

---

## D. Intégrations tierces

| Intégration | Test | Résultat | Remarque |
|---|---|---|---|
| Base de données | `health/ready` | OK (71–106 ms) | — |
| Upstash Redis | `health/ready`, console | OK (6–102 ms) | Offre gratuite : 500 000 requêtes par mois |
| Genius Pay | `health/ready` | OK (655–734 ms) | — |
| Brevo | `health/ready`, compte, rebonds sur 7 jours | OK, 0 rebond définitif | **Offre gratuite : 300 emails par jour** (H.8) |
| OneSignal | Application PRIMEO présente | OK | Secret du webhook toujours absent (H.3) |
| Cloudinary | Consommation | OK, 15 % des crédits | Génération d'images : 44 / 50 |
| Sentry | Problèmes ouverts | Les problèmes déclenchés par les tests de cet audit sont corrigés et clos | — |
| Geoapify | Autocomplétion (app) | OK | Clé visible côté navigateur par nature : la restreindre au domaine (H.6) |
| SMS Orange | Webhook | Accepte des appels sans signature | `ORANGE_WEBHOOK_SECRET` absent (H.3) |

---

## E. Sécurité

| Gravité | Constat | État |
|---|---|---|
| Moyenne | Webhook SMS Orange accepté sans signature (secret non défini) | Action manuelle (H.3) |
| Faible | Payload brut du prestataire de paiement renvoyé au pro (ses propres données) | **Corrigé** (cf2842f) |
| Faible | Clé Geoapify utilisable depuis n'importe quel site | Action manuelle (H.6) |
| — | Contrôle d'accès sur toutes les routes de lecture × 7 rôles, routes admin, données malformées | OK |

---

## F. Régressions re-testées

| Élément | Statut |
|---|---|
| Correctifs du premier audit (404 JSON, blog, h1 légal, IP Supabase, image de messagerie) | OK |
| Contenu public du CMS après les tests d'écriture (hero, histoire, mission, carrières, intro Produits) | Intact. Seule la date de mise à jour a changé, aucun texte n'a été modifié. |
| Tests backend | 1 096 / 1 096. Deux échecs ponctuels lors d'une première exécution, non reproduits sur deux relances : à surveiller. |
| Tests mobile | 180 / 180 |
| Erreurs TypeScript mobile | 46, toutes antérieures à cet audit, aucune dans les fichiers modifiés |

---

## G. Anomalies restantes

| # | Description | Priorité | Action |
|---|---|---|---|
| G.1 | Les textes modifiés dans Admin > Configuration > Emails ne sont pas utilisés à l'envoi : les emails partent des modèles Brevo. Un bandeau le signale dans l'admin. | Moyenne | **Décision à prendre** : brancher ces textes sur les envois, ou retirer la page |
| G.2 | Points de configuration du premier audit : limite Supabase par IP, lenteur sous charge en offre gratuite, mentions légales incomplètes | Haute / Moyenne | Manuel (H.1, H.2, H.4) |

---

## H. Actions manuelles nécessaires

1. **Supabase** : créer la clé secrète et l'ajouter dans Render sous `SUPABASE_SECRET_KEY`, activer « IP Address Forwarding », relever les limites de connexion.
2. **Render** : passer `primeo-api` et `primeo-admin` sur une offre payante (pas de mise en veille, meilleure tenue en charge).
3. **Secrets de webhooks** dans Render, service API : `ONESIGNAL_WEBHOOK_SECRET` et `ORANGE_WEBHOOK_SECRET`.
4. **Mentions légales** : fournir le RCCM, le n° ARTCI et le n° de TVA.
5. **Double authentification** du super-administrateur : vérifier qu'elle est activée.
6. **Geoapify** : restreindre la clé navigateur aux domaines `app.primeo.ci` et `primeo.ci`.
7. **Applications natives** : régénérer les builds iOS et Android. Ils embarqueront les correctifs « pas de déconnexion sur 429 » et « écran Abonnements ».
8. **Brevo** : l'offre gratuite plafonne à 300 emails par jour (confirmations, rappels, factures, réinitialisations). À relever avant l'ouverture.
9. **Liens externes** (réseaux sociaux, WhatsApp, organismes cités sur le site légal) : les ouvrir une fois depuis un téléphone.
10. **GA4** : aucune balise d'audience sur les sites publics. À ajouter si vous voulez ces statistiques.
11. **Données de test**, à supprimer **uniquement avec votre accord** :
    - la clé de configuration `email_template_inexistant0000`, créée par un test avant le correctif ;
    - les 14 annonces archivées « Annonce de contrôle modifiée » ;
    - les comptes `support.primeo+final3@…` et `support.primeo+pro3@…`.
12. **Paiements non finalisés** : des paiements initiés pendant les tests sont visibles en « En attente » dans l'historique du pro 01. Ils n'ont jamais été payés et sont sans effet.

---

## I. Recommandations

- **Avant l'ouverture :** H.1, H.2, H.3 et H.8, puis une réservation complète réelle (paiement → webhook → facture → email).
- **Après l'ouverture :**
  - alerte Sentry sur les nouvelles erreurs (le bruit des erreurs 400 a été supprimé) ;
  - surveillance des codes 429 dans Supabase Auth et du quota Upstash.
- **Décision G.1** : soit brancher les textes de l'admin sur l'envoi (Brevo accepte un contenu HTML direct), soit retirer la page pour éviter toute confusion.

---

## J. Conclusion

**Prêt pour la production : avec réserves.** Chaque route, chaque écran et chaque page a été parcouru. Les 9 anomalies corrigées touchaient :
- l'affichage de l'historique d'abonnement des pros ;
- la robustesse de l'API admin face aux données invalides ;
- la performance de la messagerie ;
- la qualité des alertes Sentry ;
- l'exposition d'un payload de paiement.

Toutes sont vérifiées en production. Il ne reste aucun bug fonctionnel connu côté utilisateur. Les réserves relèvent de la configuration des services (H.1 à H.3, H.8) et des informations légales (H.4).

### Commits de cet audit
- `1133ddb` — Messagerie : liste des conversations en une requête groupée (2,4 s → 0,4 s)
- `265aef5` — API : corps invalide refusé en 400 sur les écritures du CMS ; modèles d'email limités aux modèles connus ; bandeau dans l'admin
- `cf2842f` — Pros : historique d'abonnement (dates, statuts, transactions) ; ticket sans identifiant ; payload de paiement retiré
- `d4a2fff` — API admin : validation des sections Produits ; message dédié aux variables de modèle d'email
- `5be199d` — API : erreurs Prisma converties avant Sentry
