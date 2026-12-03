# Documentation et centre d'aide : mise à jour du 03/12/2026

Commits : 6475c84 et 94d966c (branche main, déployés sur Render).

## 1. Audit : écarts constatés

Chaque page a été comparée au code actuel (application, API, back-office).

| Page | Écart | Type |
|---|---|---|
| Guide client | Le solde du portefeuille était décrit comme « automatiquement déduit ». Il n'est utilisé que si le client choisit « Oui, utiliser mon solde ». | Faux |
| Guide client | Règle du mot de passe sans « 1 minuscule ». | Incomplet |
| Guide client | « Réserver une table » présenté comme toujours disponible. Il ne l'est que si le restaurant a activé l'option. | Faux |
| Guide client | Absents : dates alternatives, adresse approximative puis exacte, bouton « Localiser » dans l'email, rappels 7 jours et 1 jour avant, email d'invitation à laisser un avis. | Manquant |
| Guides résidence, hôtel, immobilier | Aucune mention des formules (Starter, Business, Entreprise), des boosts, des publications supplémentaires, des codes promo sur l'abonnement, du renouvellement ni du délai de grâce. | Manquant |
| Guides résidence, hôtel, immobilier | Vidéo et visite 3D « non disponibles sur tous les comptes » : formules non précisées. | Imprécis |
| Guides résidence, hôtel, immobilier | Absents : saisie de la position GPS, confidentialité de l'adresse, accès au calendrier depuis le tableau de bord. | Manquant |
| Guide restaurant | L'activation de la réservation de tables était placée dans l'assistant de création. C'est en réalité l'interrupteur « Proposer la réservation de tables », désactivé par défaut, dans Paramètres → Réservations ou dans l'écran Tables. | Faux |
| Guide revenus | Absents : formules, boosts, publications supplémentaires, collaborateurs, parrainage professionnel. | Manquant |
| Documentation | Aucun guide administrateur. | Manquant |
| Recherche de la documentation | Seuls les titres étaient indexés : « boost », « GPS » ou « code promo » ne trouvaient rien. | Anomalie |
| FAQ (60 questions) | 9 réponses périmées : portefeuille, adresse exacte, table de restaurant, annonce invisible, vidéo, visite 3D, notifications, avis, adresse visible. Aucune question sur les abonnements ni les boosts. | Faux ou manquant |
| Chatbot | Disait que le remboursement est « déduit automatiquement » des prochaines réservations. | Faux |
| Captures d'écran | Les guides n'ont pas de vraies captures, seulement des emplacements « (à venir) ». Les descriptions textuelles ont été alignées sur l'interface actuelle. | Constat |

Aucune fonctionnalité documentée n'a disparu de l'application : rien n'a donc été retiré. Les points déjà corrects sont conservés tels quels, notamment :
- inscription client sans code, code professionnel de 10 minutes ;
- les 3 options de paiement ;
- l'expression d'intérêt immobilier ;
- le barème d'annulation ;
- le versement minimum de 1 000 FCFA.

## 2. Mises à jour effectuées

### Guides (mention « Mis à jour en décembre 2026 »)

- **Client** :
  - choix explicite du portefeuille ;
  - mot de passe ;
  - dates alternatives (jusqu'à 3) ;
  - réservation de table seulement si le restaurant la propose ;
  - zone approximative puis adresse exacte, bouton « Localiser » ;
  - rappels 7 jours et 1 jour avant ;
  - invitation à laisser un avis.
- **Résidence, hôtel, immobilier** :
  - nouvelle section « Formule, boosts et visibilité » ;
  - bloc « Position GPS et confidentialité de l'adresse » ;
  - limites de publications par formule ;
  - vidéo (Business et Entreprise) et visite 3D (Entreprise) ;
  - calendrier ouvert depuis le tableau de bord, avec sélecteur d'annonce.
- **Restaurant** :
  - encadré sur l'interrupteur « Proposer la réservation de tables » (désactivé par défaut, effet sur la fiche client) ;
  - étape « Configuration » corrigée ;
  - adresse toujours visible ;
  - nouvelle section formule et boosts (limites en menus).
- **Revenus**, 4 nouvelles sections :
  - **Formules d'abonnement** : tableau, prorata, code promo, lien de renouvellement valable 45 jours, délai de grâce de 7 jours, suspension puis réactivation des annonces ;
  - **Boosts** : gratuits selon le quota (2 ou 7), payants à 2 000 FCFA, 3 jours ;
  - **Publications supplémentaires** : 500 FCFA par mois, prorata ;
  - **Collaborateurs** (rôles Administrateur, Éditeur, Lecteur) **et parrainage**.
- **Nouveau guide administrateur** (`/documentation/guide-admin.html`) :
  - rôles et 2FA ;
  - modération (KYC, annonces, plats) ;
  - réservations et litiges ;
  - abonnements et versements ;
  - configuration (formules, boosts, codes promo, emails, options) ;
  - communication (push, email, WhatsApp et Telegram) ;
  - support et chatbot ;
  - site vitrine et FAQ ;
  - journaux.

  Il ne contient ni l'adresse du back-office ni aucun identifiant. Il est marqué `noindex` et exclu du sitemap.

### Page Documentation

- Nouvelles cartes de sections, nouvelle catégorie « Pour les administrateurs » et son raccourci, textes d'introduction à jour.
- Recherche : le texte de chaque section est indexé et les résultats sont classés par pertinence (titre d'abord).

### Centre d'aide (FAQ : 74 questions, contre 60)

- **9 réponses corrigées** (liste ci-dessus).
- **14 questions ajoutées** :
  - dates indisponibles ;
  - restaurant qui n'affiche que « Commander » ;
  - position GPS ;
  - calendrier ;
  - activation des tables par le restaurateur ;
  - collaborateurs ;
  - formules ;
  - changement de formule ;
  - code promo sur l'abonnement ;
  - lien de renouvellement ;
  - non-renouvellement ;
  - boosts ;
  - limite de publications ;
  - paiement effectué mais pas encore activé.
- **Nouvelle catégorie** « Abonnements et boosts », placée après « Comptes professionnels ».
- Contenu mis à jour aux 4 endroits concernés, pour qu'ils restent identiques :
  - base de production (table `faqs`) : 9 réponses modifiées, 14 lignes ajoutées, **aucune suppression** ;
  - contenu par défaut du backend ;
  - copie de secours du site ;
  - données structurées FAQPage (SEO).
- Chatbot : réponse sur le portefeuille et le restaurant corrigée, nouvelle entrée « formules et boosts ».

## 3. Tests

| Test | Résultat |
|---|---|
| Build du site (copie locale) | OK |
| Liens internes des 9 pages (documentation, 7 guides, centre d'aide), y compris les liens des réponses FAQ et les ancres `#section` | 106 liens en production : **0 erreur 404, 0 ancre manquante, 0 erreur JavaScript** ✅ |
| API `GET /api/website/faq` | 74 questions, nouveau contenu servi ✅ |
| Catégories affichées dans le centre d'aide | 11 catégories, « Abonnements et boosts » à sa place ✅ |
| Recherche dans la FAQ : « boost » | 4 résultats, dont « Qu'est-ce qu'un boost… » ✅ |
| Recherche dans la FAQ : « abonnement » | 7 résultats, dont formules, changement, code promo ✅ |
| Recherche dans la FAQ : « table » | 5 résultats, dont réserver une table, « Commander » seul, activation restaurateur ✅ |
| Recherche dans la FAQ : « portefeuille » | 7 résultats ✅ |
| Recherche dans la FAQ : « GPS » | 1 résultat (emplacement exact) ✅ |
| Recherche dans la FAQ : « visite 3D » | 3 résultats ✅ |
| Recherche dans la FAQ : « remboursement » | 5 résultats ✅ |
| Recherche dans la documentation : « GPS », « boost », « versement », « réservation de tables », « 2FA », « iCal » | Section la plus pertinente en premier ✅ (après correction ; avant, « GPS » ne renvoyait rien) |
| Tests backend | 108 suites, 1 093 tests réussis ; typage OK |

## 4. Actions manuelles

1. **Captures d'écran** : les guides affichent encore des emplacements « Capture d'écran — … (à venir) ». Il faut des captures réelles de l'application, prises sur un compte de démonstration sans données personnelles.
2. Si vous modifiez un tarif ou un quota dans Admin → Configuration (formules, boosts), les chiffres écrits dans les guides et la FAQ (9 000, 24 000, 2 000, 500 FCFA, 2 et 7 boosts) ne se mettent pas à jour seuls : mettez à jour la FAQ depuis Admin → Site vitrine → FAQ, et prévenez-moi pour les guides.
3. Toujours en attente de votre accord : la suppression des 14 annonces archivées « Annonce de contrôle modifiée » (comptes 01, 02, 03).
