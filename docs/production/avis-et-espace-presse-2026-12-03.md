# Avis post-séjour et articles presse — 03/12/2026

## 1. Système d'avis

### Vérifications (code + tests réels en production)

| Point | Résultat |
|---|---|
| Création, lecture, modification/suppression (7 jours), réponse du pro, modération admin | Implémenté et testé en réel |
| Avis possible seulement sur une réservation `completed` | OK : avant la clôture → 400 « Vous ne pouvez noter qu'une réservation terminée » |
| Lien réservation / annonce / pro | OK : `bookingId` (unique), `propertyId`, auteur ; le pro est notifié et voit l'avis |
| Notes par critère (propreté, communication, exactitude, emplacement, rapport qualité-prix ; cuisine, service, ambiance pour les restaurants) | OK (testé : 5/5/4/5/4 enregistrés et affichés) |
| Réponse du pro | OK, visible sous l'avis (« Réponse de l'hôte ») ; un client ne peut pas répondre (403) |
| Modération admin | Masquer → l'avis disparaît de la fiche ; réafficher → il revient ; supprimer → retiré, note recalculée |

### Email d'invitation (J+1)

N'existait pas : **implémenté**. La tâche de clôture tourne à 03:30. Elle tourne aussi au démarrage du serveur, pour rattraper les nuits où il était en veille. Elle passe en `completed` les séjours dont le départ est passé. Elle envoie ensuite, une seule fois par réservation sans avis :

- un email Brevo « Comment s'est passé votre séjour à … ? » (variante « repas » pour les restaurants) ;
- une notification push ;
- une notification in-app.

Caractéristiques de l'email :

- Expéditeur : `contact@primeo.ci`.
- Charte Primeo : logo, bandeau bleu, filet orange, pied de page standard.
- Bouton « Laisser mon avis » vers `app.primeo.ci/bookings/<id>/review`.
- Rattrapage sur 14 jours.

### Test de bout en bout

Réalisé sur le compte client d'audit, sur « Studio Design Marcory Zone 4 » (tibeleyeo01) :

1. Réservation créée, puis séjour placé du 30/11 au 02/12.
2. Clôture lancée : `completed`, 1 invitation envoyée. Un second passage n'envoie aucun doublon.
3. Email reçu dans Gmail et vérifié : expéditeur `contact@primeo.ci`, « Bonjour Awa », bon bouton. Statut Brevo : `delivered`.
4. Lien ouvert dans l'application connectée : le formulaire d'avis s'ouvre directement.
5. Avis envoyé depuis le formulaire (Playwright). Il est visible sur la fiche (note, critères, commentaire), dans « Mes avis » et dans les avis reçus du pro.
6. Réponse du pro, puis masquage, réaffichage et suppression par l'admin : tout est OK. L'avis de test est supprimé.

### Anomalies corrigées

1. Invitation inexistante → implémentée (email, push, in-app, lien direct).
2. L'email annonce « 30 jours pour laisser un avis », mais ce délai n'était pas appliqué → appliqué (400 au-delà).
3. Lien ouvert sans être connecté : le formulaire était perdu après la connexion → il s'ouvre maintenant juste après la connexion.
4. Le formulaire annonçait « examiné par notre équipe avant publication », ce qui est faux (publication immédiate, modération a posteriori) → textes corrigés.
5. Rattrapage : un client pouvait recevoir plusieurs invitations d'un coup → au plus une par client et par passage.

## 2. Articles presse

- **Admin** : nouvelle carte « Articles presse » dans Site vitrine. Elle contient :
  - la liste (titre, date de publication, statut Publié / Programmé / Brouillon, actions) ;
  - la création et la modification : titre, catégorie, date, statut, chapeau, éditeur riche, couverture Cloudinary ;
  - la publication/dépublication en un clic ;
  - la suppression, qui supprime aussi la couverture sur Cloudinary.
- **API** : table `press_articles`. La route publique `/api/website/press/articles` renvoie les articles publiés dont la date est passée, du plus récent au plus ancien. Le contenu est nettoyé côté serveur.
- **Vitrine** : les communiqués sont lus depuis la base et le compteur « Communiqué(s) publié(s) » est dynamique. Le communiqué écrit dans la page n'apparaît que si l'API est injoignable.
- Le communiqué de lancement (février 2025) a été repris dans la base.

### Tests (admin → vitrine, en production)

| Étape | Résultat |
|---|---|
| Création (titre, date, statut publié, contenu, couverture) | Affiché en 1re position sur primeo.ci, avec la couverture ; compteur à 2 |
| Modification du titre | Titre mis à jour sur le site |
| Dépublication | Disparu du site ; compteur à 1 |
| Suppression | Retiré de l'admin ; couverture supprimée de Cloudinary |

Anomalie trouvée et corrigée pendant le test : choisir la date du jour programmait l'article à midi. Il n'apparaissait donc pas avant midi. Désormais, la date du jour publie immédiatement.
