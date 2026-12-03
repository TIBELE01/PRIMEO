# Email de confirmation : bouton « Localiser … » — 03/12/2026

## Ce qui a été ajouté

L'email envoyé au client quand sa réservation est confirmée contient maintenant un bouton vers l'itinéraire Google Maps. Il apparaît au-dessus du bouton « Voir ma réservation ».

| Secteur | Libellé du bouton |
|---|---|
| Résidence | 📍 Localiser ma résidence |
| Hôtel | 📍 Localiser mon hôtel |
| Immobilier (location et vente) | 📍 Localiser mon bien |
| Restaurant | 📍 Localiser mon restaurant |

**Le lien :** `https://www.google.com/maps/dir/?api=1&destination=<latitude>,<longitude>`.
- C'est le format officiel de Google Maps pour un itinéraire.
- Sur téléphone, il ouvre l'application Google Maps avec l'itinéraire vers le bien, depuis la position du client.
- Sur ordinateur, il ouvre Google Maps dans le navigateur.

**Destination :**
- les coordonnées GPS exactes du bien, saisies par le pro ;
- à défaut, l'adresse « rue, ville, Côte d'Ivoire » ;
- sans aucune des deux, pas de bouton.

L'email est envoyé seulement une fois la réservation confirmée. L'adresse exacte qu'il contient ne contredit donc pas la règle « approximative avant confirmation ».

## Autres changements dans le même email

- **Nouvelle ligne « Adresse »** dans le récapitulatif.
  - La rue saisie par le pro est échappée, pour qu'aucun code ne puisse être injecté dans l'email.
  - La ville n'est pas répétée quand la rue la contient déjà.
- **Confirmation manuelle par le pro** (bouton « Confirmer » côté professionnel, et demandes immobilières acceptées) : **aucun email n'était envoyé au client** jusque-là. Il reçoit maintenant l'email de confirmation, avec le bouton.
- **Demande immobilière acceptée** : l'email s'intitule « Demande acceptée — … ». Il n'affiche ni arrivée ni départ, et invite à convenir d'une visite depuis la messagerie.
- **Restaurant** : la ligne « Voyageurs » devient « Personnes ».

Les trois cas d'envoi sont couverts :
- paiement Genius Pay confirmé ;
- réservation confirmée dès sa création (sans paiement en ligne, ou restaurant) ;
- confirmation manuelle par le pro.

## Tests en production (compte client d'audit)

| Secteur | Annonce | Email reçu | Bouton | Destination générée |
|---|---|---|---|---|
| Résidence | Apparemment 2 pièces (Daloa) | « Réservation confirmée » | 📍 Localiser ma résidence | `…destination=6.886548%2C-6.453849` |
| Hôtel | Hôtel Les Palmiers (Yamoussoukro) | « Réservation confirmée » | 📍 Localiser mon hôtel | `…destination=6.82%2C-5.276` |
| Restaurant | Le Jardin Céleste (Abidjan) | « Table confirmée » | 📍 Localiser mon restaurant | `…destination=5.3828%2C-3.9663` |
| Immobilier | Appartement 3 pièces (Daloa), accepté par le pro | « Demande acceptée » | 📍 Localiser mon bien | `…destination=6.8651417%2C-6.4595465` |

**À savoir :** Brevo réécrit tous les liens des emails pour mesurer les clics. Le bouton pointe donc d'abord vers un lien de suivi Brevo, qui redirige vers Google Maps. C'est le comportement normal du suivi des clics, déjà actif pour tous les liens de nos emails.

Toutes les réservations de test ont été annulées.

## Tests automatisés

Backend : 1 081 tests réussis. Les nouveaux tests couvrent :
- les libellés par secteur ;
- le lien Google Maps ;
- l'échappement de l'adresse ;
- l'absence de bouton sans localisation, ou avec un lien non Google ;
- la version « demande immobilière ».
