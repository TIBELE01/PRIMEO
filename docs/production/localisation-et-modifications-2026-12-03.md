# Localisation des biens, modification d'un bien et du profil client — 03/12/2026

## 1. Localisation des biens

### État constaté

| Point | Constat |
|---|---|
| Saisie des coordonnées par le pro | **Impossible.** Le formulaire n'avait que ville, adresse et pays. Les coordonnées venaient uniquement du géocodage automatique de l'adresse. |
| Modification de l'adresse | Le géocodage écrasait toujours les coordonnées, même quand des coordonnées étaient fournies. |
| Quartier | Aucun champ dédié. |
| Carte sur la fiche | Image fixe. Sur le web, elle dépendait d'une variable de build sans valeur de repli. |
| Approximatif / exact | `isBooked={false}` était codé en dur : la carte n'était **jamais** exacte, même après confirmation. |
| Confidentialité | **Faille.** L'API renvoyait la rue et les coordonnées exactes à tout le monde, connecté ou non. Le cercle « approximatif » était en plus centré pile sur le bien. |

### Corrections

**API**
- Nouveau module `location-privacy.ts`. Avant une réservation confirmée, l'API ne renvoie ni la rue ni les coordonnées exactes : seulement un point arrondi au centième de degré (environ 1,1 km, toujours le même pour un bien), le quartier et la ville. Les réponses portent `locationPrecision: "approximate"` et `approximateRadius: 900`.
- L'adresse exacte (`locationPrecision: "exact"`) est servie :
  - au propriétaire ;
  - à l'admin ;
  - au client dont la réservation sur ce bien est **confirmée ou terminée** ;
  - pour les restaurants, toujours (ce sont des lieux ouverts au public).
- Cette règle s'applique à la fiche, à la recherche, aux favoris et au détail d'une réservation non confirmée. Le détail de réservation masquait déjà la rue ; il masque maintenant aussi les coordonnées.
- Nouveau champ `district` (quartier), migration `20261203120000_property_district`. Quand il est vide, le quartier est déduit de l'adresse : tout ce qui suit la première virgule.
- Un point placé par le pro n'est plus écrasé par le géocodage. Le géocodage ne sert que si aucune coordonnée n'est fournie et que l'adresse change.

**Application**
- **Fiche :** carte interactive (Leaflet + tuiles Geoapify), qu'on peut déplacer et zoomer.
  - Avant réservation : un cercle de zone, avec « Quartier, Ville ».
  - Après confirmation : un repère, l'adresse complète et un bouton « Itinéraire ».
- **Formulaire pro**, étape Informations :
  - champ « Quartier » ;
  - bouton « Localiser l'adresse » ;
  - carte où l'on touche ou fait glisser le repère ;
  - champs latitude et longitude modifiables à la main.

### Tests en production

| Test | Résultat |
|---|---|
| Création d'un bien avec coordonnées GPS (5.369812, -3.940233) | Coordonnées enregistrées en base à l'identique, avec le quartier |
| Résidence, client sans réservation | Zone approximative, sans rue. Carte : cercle, aucun repère |
| Résidence, réservation confirmée | Adresse exacte « Tazibouo 2 ». Carte : repère |
| Hôtel, avant puis après confirmation | Approximatif, puis exact (« Avenue Houphouët-Boigny ») |
| Immobilier : demande d'intérêt en attente, puis confirmée par le pro | Approximatif (fiche et détail de réservation), puis exact (« Orly 2 ») |
| Restaurant | Toujours exact |
| Recherche publique | Annonces approximatives, sans rue |
| Pro : repère déplacé sur la carte, puis enregistrement | Coordonnées mises à jour dans la base, message « Annonce mise à jour ! » |

Nettoyage après les tests :
- les 3 réservations de contrôle ont été annulées ;
- le bien de test a été supprimé ;
- l'annonce modifiée a été remise dans son état d'origine.

## 2. Bug : modification des informations du compte client

**Cause, reproduite en production :**
- **Téléphone vide** : les comptes créés avec Google n'ont pas de numéro. L'écran envoyait `phone: ""`, et l'API répondait « Numéro de téléphone invalide » (400). Ces comptes ne pouvaient **jamais** enregistrer leur profil.
- **Date de naissance** : l'écran impose le format AAAA-MM-JJ, alors que l'API exigeait une date ISO complète. Toute date saisie donnait « Date invalide » (400).
- La date existante n'était jamais pré-remplie : l'écran lisait `dateOfBirth`, alors que l'API renvoie `birthDate`. Elle s'affichait aussi au format ISO brut.

**Corrections :**
- L'API ignore un téléphone vide.
- La date est acceptée au format AAAA-MM-JJ ou ISO. Une date impossible ou future est refusée avec un message clair.
- L'écran pré-remplit la date et les champs pro, vérifie le téléphone avant l'envoi, et affiche la date au format JJ/MM/AAAA.

**Tests :**
- Chaque champ seul, puis tous ensemble (y compris avec un téléphone vide) : 200.
- Valeurs invalides : 400 avec un message explicite.
- Dans l'application : message « Votre profil a été mis à jour », puis valeurs relues après rechargement de la page et après reconnexion.
- Le compte d'audit a été remis dans son état d'origine.

L'email n'est pas modifiable depuis cet écran (il est seulement affiché). Le changer demande une vérification de la nouvelle adresse, qui n'existe pas aujourd'hui.

## 3. Bug : modification des biens (comptes pros)

**Cause, reproduite sur les 56 annonces actives des 4 comptes :** le formulaire renvoie l'annonce telle que l'API la sert, et la validation exigeait un nombre ou rien. Or :
- `surface` est un décimal servi en texte (« 80 ») ;
- les champs vides sont à `null` (`cuisineType`, `yearBuilt`, `rooms`, `capacity`, `bathrooms`…).

**Toute** modification était donc refusée (400), pour la résidence, l'hôtel, l'immobilier et le restaurant.

**Corrections :**
- L'API convertit `null` en « absent » et les nombres en texte en nombres, avant validation (création comme modification). Une valeur vraiment invalide (« grande ») reste refusée.
- Le formulaire convertit la surface en nombre au chargement et retire les `null` avant l'envoi.

**Tests en production :** une annonce par compte (résidence, hôtel, immobilier, restaurant). Titre, description, prix, surface, coordonnées et quartier modifiés : 200, valeurs relues identiques, puis remise en état. Dans l'application : modification du titre et du repère GPS, parcours de toutes les étapes, puis « Annonce mise à jour ! » (PATCH 200).

**À savoir (règle existante, non modifiée) :** modifier une annonce **active** la renvoie en modération (« en attente ») jusqu'à validation par l'admin. Le restaurant de test, repassé en attente, a été réapprouvé.

## Tests automatisés

- Backend : 1 075 tests réussis, dont 11 nouveaux (confidentialité de l'adresse, normalisation des biens, validation du profil).
- Mobile : 180 tests réussis.
- Aucune erreur 5xx dans les journaux de l'API depuis le déploiement.
