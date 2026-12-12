-- Prix des annonces en BIGINT : un prix de vente immobilier peut dépasser la limite
-- int32 (2 147 483 647 FCFA). Conversion sans perte : toutes les valeurs INTEGER
-- existantes tiennent dans un BIGINT. Opération rapide sur la table properties
-- (réécriture de la table, verrou exclusif le temps de la conversion).
ALTER TABLE "properties"
  ALTER COLUMN "pricePerNight" SET DATA TYPE BIGINT,
  ALTER COLUMN "pricePerMonth" SET DATA TYPE BIGINT,
  ALTER COLUMN "priceSale"     SET DATA TYPE BIGINT;
