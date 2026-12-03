# Paiements pro, réservation de tables, calendrier pro — 03/12/2026

Commits : fef8163, a9aa786, 81bd1a0, 49615e1, 5f5ad36 (branche main, déployés sur Render).

---

## 1. Paiement des boosts, publications supplémentaires et abonnements

### Diagnostic

Reproduction en production avec les comptes pro 01, 02, 03 et 07 :

| Achat | Requête | Réponse | Page Genius Pay |
|---|---|---|---|
| Boost payant | `POST /api/boosts` `{type:"paid"}` | 201 en ~2 s | « Payer 2 000 XOF », valide |
| Publications supplémentaires | `POST /api/subscriptions/slots/purchase` | 200 en 2 à 8 s | « Payer 468 XOF » (prorata), valide |
| Renouvellement (email) | lien Genius Pay copié dans l'email | — | **« Lien expiré »** |

Les clés, les montants et l'URL de webhook étaient corrects. Les liens créés à l'instant fonctionnaient : un lien suivi pendant 40 minutes est resté valide. En revanche, tous les liens de plus d'un jour testés (1er décembre, 20 et 27 novembre) affichaient « Lien expiré ». Les journaux montrent d'ailleurs des webhooks `payment.expired` envoyés par Genius Pay.

### Causes et corrections

| # | Cause | Correction |
|---|---|---|
| 1 | **L'email de renouvellement contenait directement le lien Genius Pay.** Un lien Genius Pay expire : quand le pro cliquait des heures ou des jours plus tard, il tombait sur « Lien expiré ». | L'email contient maintenant un **lien Primeo signé**, valable 45 jours, qui couvre l'échéance et le délai de grâce. À chaque clic, l'API crée un paiement Genius Pay neuf et redirige immédiatement vers sa page. Si une page a été créée il y a moins de 15 minutes, elle est réutilisée, ce qui évite les doubles paiements. Si l'abonnement est déjà payé, le pro revient à l'écran Abonnement. Si le lien a été modifié ou est périmé, une page « Lien de paiement expiré » s'affiche. |
| 2 | **Aucun délai maximal sur l'appel à Genius Pay.** Si Genius Pay répondait lentement, le bouton tournait sans fin. | Délai maximal de 20 s et un nouvel essai automatique en cas d'erreur réseau ou serveur. Ensuite, message clair : « Le service de paiement ne répond pas pour le moment… » (erreur 502). |
| 3 | **Sur le web, la page de paiement s'ouvrait après la réponse de l'API.** Les navigateurs, Safari iPhone en particulier, bloquent alors l'ouverture : le pro restait sur place ou voyait un ancien onglet. | Un onglet « Ouverture de la page de paiement sécurisée… » s'ouvre dès le clic, puis le lien Genius Pay s'y charge. Si l'onglet est bloqué, la page de paiement remplace l'onglet courant. Appliqué aux boosts, aux publications et au changement de formule. |
| 4 | Les adresses de retour après paiement menaient à des écrans inexistants. | Retour vers Paramètres > Boosts, Abonnement ou Publications supplémentaires. |
| 5 | Aucune notification à l'activation des publications supplémentaires. | Notification et email de reçu « N publication(s) supplémentaire(s) activé(es) ». |

Les vérifications existantes du webhook n'ont pas été modifiées :
- signature HMAC SHA-256 (`X-Webhook-Signature`) ;
- horodatage ;
- anti-rejeu.

Les activations après paiement non plus :
- boost → `activatePaidBoost` ;
- renouvellement → `applyRenewalPayment` ;
- publications → `activatePurchasedSlots` ;
- changement de formule → `applyPaidPlanChange`.

### Tests en production (application web, après déploiement)

| Test | Résultat |
|---|---|
| Boost payant (compte 01, « Apparemment 2 pièces ») | Onglet ouvert au clic, page « Payer 2 000 XOF » chargée 4 s plus tard ✅ |
| Boost gratuit (même annonce) | Activé immédiatement pour 3 jours (jusqu'au 06/12), quota passé de 4 à 3 ✅ |
| 1 publication supplémentaire (compte 02) | Onglet ouvert au clic, page « Payer 468 XOF » ✅ |
| Lien de renouvellement invalide | Page 410 « Lien de paiement expiré » ✅ |
| Lien de renouvellement valide | Testé automatiquement (redirection 302 vers un paiement neuf, réutilisation, déjà payé, résilié, Genius Pay indisponible) ✅. **Pas testé en production** : il faut un abonnement à échéance pour recevoir un vrai email. |
| Activation après paiement | Couverte par les tests automatisés du webhook. **Aucun paiement réel n'a été effectué** : les deux paiements de test (boost MTX-HRBXR01LSW, publication MTX-EFGEGQF94N) restent « initiés » et expireront d'eux-mêmes. |

**Action manuelle conseillée :** payer un boost réel de 2 000 FCFA depuis votre téléphone, puis vérifier que le boost apparaît dans « Boosts actifs » et que la notification arrive.

---

## 2. Restaurant : « Proposer la réservation de tables »

**Déjà en place avant ce travail :**
- la colonne `tableReservationEnabled` (désactivée par défaut) ;
- sa présence dans la réponse de l'API ;
- l'affichage des boutons côté client ;
- un interrupteur dans l'écran Tables.

**Ajouts :**
- **Paramètres > Réservations** (comptes restaurant uniquement) : interrupteur « Proposer la réservation de tables ». Explication affichée : activé, les clients voient « Réserver une table » et « Commander » ; désactivé, seul « Commander » est proposé.
- Écran Tables : même libellé.
- **API :**
  - la valeur doit être `true` ou `false` (sinon erreur 400) ;
  - la réservation de table est **refusée (400)** quand l'option est désactivée, même par un appel direct ou depuis un ancien écran ;
  - le bouton n'est donc pas seulement masqué.
- Les réservations existantes ne sont pas touchées.

### Tests en production (Le Jardin Céleste, compte 07, et le compte client d'audit)

| Test | Résultat |
|---|---|
| Interrupteur désactivé dans Paramètres | Enregistré (`false`) ✅ |
| Fiche client, option désactivée | « Réserver une table » absent, « Commander » présent ✅ |
| Réservation directe par l'API, option désactivée | 400 « Ce restaurant ne propose pas la réservation de tables… » ✅ |
| Interrupteur activé | Enregistré (`true`) ✅ |
| Fiche client, option activée | Les deux boutons sont présents ✅ |
| Menu (commande de plats) | Disponible dans les deux cas (6 plats) ✅ |

L'option du Jardin Céleste a été remise sur **activée**, son état d'origine.

---

## 3. Onglet « Calendrier » des comptes pro

### Cause

Le raccourci « Calendrier » du tableau de bord ouvrait l'écran **sans préciser l'annonce**. L'écran ne lançait alors aucune requête, et son indicateur de chargement, actif au départ, ne s'arrêtait jamais. L'API n'était pas en cause : elle répond en 0,3 s pour les 4 comptes, avec les bonnes données (jours réservés et bloqués).

Reproduit avec tibeleyeo01@gmail.com : après 10 s, aucune requête vers `/availabilities` et aucun jour affiché.

### Correction

- Sans annonce précisée, l'écran charge les annonces du pro :
  - il exclut les archivées et place les annonces en ligne en premier ;
  - il sélectionne la première ;
  - il affiche un sélecteur d'annonces en haut.
- État vide : « Aucune annonce pour le moment… ».
- En cas d'erreur réseau : bandeau « Appuyez pour réessayer » au lieu d'un chargement sans fin.
- La sélection d'une plage de dates est calculée indépendamment du fuseau horaire du téléphone.
- Les messages d'erreur de l'API sont affichés.
- L'ouverture depuis une annonce (Propriétés > Calendrier) fonctionne comme avant.

### Tests en production

| Test | Résultat |
|---|---|
| Affichage, compte 01 (résidence) | Calendrier de décembre affiché, 3 et 4 décembre « Réservé » ✅ |
| Affichage, compte 02 (hôtel) | Affiché ✅ |
| Affichage, compte 03 (immobilier) | Affiché ✅ |
| Compte 07 (restaurant) | Pas de calendrier par annonce : les tables fonctionnent par créneaux horaires. Rien à corriger. |
| Navigation mois suivant / précédent | Décembre → janvier → février → janvier → février, une requête par mois ✅ |
| Changement d'annonce dans le sélecteur | Calendrier rechargé pour l'annonce choisie ✅ |
| Blocage manuel du 10 au 11 février 2027 (« Studio Daloa ») | Jours en rouge, enregistrés en base ✅, puis débloqués (état d'origine rétabli) ✅ |

---

## Tests automatisés

- Backend : 107 suites, 1 093 tests réussis. Nouveaux tests :
  - lien de renouvellement : signature, falsification, expiration, route ;
  - refus de réservation quand la réservation de tables est désactivée.
- Application : 20 suites, 180 tests réussis ; aucune nouvelle erreur de typage.

## Actions manuelles

1. Payer un boost réel depuis votre téléphone pour confirmer l'activation de bout en bout.
2. Au prochain email de renouvellement, cliquer sur « Payer mon abonnement » : la page Genius Pay doit s'ouvrir même plusieurs jours après l'envoi.
3. Les 14 annonces archivées « Annonce de contrôle modifiée » des comptes 01, 02 et 03 ne sont pas visibles du public. Je ne les ai pas supprimées : dites-moi si vous voulez que je le fasse.
