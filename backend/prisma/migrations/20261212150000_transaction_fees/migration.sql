-- CreateEnum
CREATE TYPE "FeeBearer" AS ENUM ('primeo', 'professional');

-- AlterTable
ALTER TABLE "payouts" ADD COLUMN     "feeFixed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "feeMethod" TEXT,
ADD COLUMN     "feeSource" TEXT;

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "feeBearer" "FeeBearer",
ADD COLUMN     "feeCategory" TEXT,
ADD COLUMN     "processingFee" INTEGER,
ADD COLUMN     "processingFeeAt" TIMESTAMP(3),
ADD COLUMN     "processingFeeFixed" INTEGER,
ADD COLUMN     "processingFeePercent" DECIMAL(5,2),
ADD COLUMN     "processingFeeSource" TEXT,
ADD COLUMN     "processingMethod" TEXT,
ADD COLUMN     "processingNet" INTEGER,
ADD COLUMN     "processingRawMethod" TEXT;

-- CreateTable
CREATE TABLE "transaction_fee_rates" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "methodType" TEXT NOT NULL,
    "percent" DECIMAL(5,2) NOT NULL,
    "fixedFee" INTEGER NOT NULL DEFAULT 0,
    "matchKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transaction_fee_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_fee_categories" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "bearer" "FeeBearer" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transaction_fee_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_fee_changes" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityCode" TEXT NOT NULL,
    "entityLabel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "oldValue" JSONB,
    "newValue" JSONB,
    "reason" TEXT NOT NULL,
    "adminId" TEXT,
    "adminName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_fee_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "transaction_fee_rates_code_key" ON "transaction_fee_rates"("code");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_fee_categories_code_key" ON "transaction_fee_categories"("code");

-- CreateIndex
CREATE INDEX "transaction_fee_changes_createdAt_idx" ON "transaction_fee_changes"("createdAt");

-- CreateIndex
CREATE INDEX "transactions_feeBearer_processingFeeAt_idx" ON "transactions"("feeBearer", "processingFeeAt");


-- ── Sécurité (RLS) ───────────────────────────────────────────────────────────
-- Même convention que les autres tables : RLS activé sans politique pour les rôles
-- anon / authenticated → aucun accès direct depuis un client Supabase. Tout passe par
-- l'API, qui limite le professionnel à ses propres transactions et réserve la
-- modification des tarifs aux administrateurs.
ALTER TABLE "transaction_fee_rates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transaction_fee_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transaction_fee_changes" ENABLE ROW LEVEL SECURITY;

-- ── Historique des paramètres : non modifiable, non supprimable ────────────────
CREATE OR REPLACE FUNCTION transaction_fee_changes_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'transaction_fee_changes est en ajout seul';
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER transaction_fee_changes_no_update
  BEFORE UPDATE OR DELETE ON "transaction_fee_changes"
  FOR EACH ROW EXECUTE FUNCTION transaction_fee_changes_immutable();

-- ── Instantané des frais d'une transaction : figé une fois enregistré ──────────
CREATE OR REPLACE FUNCTION transactions_fee_snapshot_frozen() RETURNS trigger AS $$
BEGIN
  IF OLD."processingFeeAt" IS NOT NULL AND (
       NEW."processingFee"        IS DISTINCT FROM OLD."processingFee"
    OR NEW."processingNet"        IS DISTINCT FROM OLD."processingNet"
    OR NEW."processingFeePercent" IS DISTINCT FROM OLD."processingFeePercent"
    OR NEW."processingFeeFixed"   IS DISTINCT FROM OLD."processingFeeFixed"
    OR NEW."processingMethod"     IS DISTINCT FROM OLD."processingMethod"
    OR NEW."processingFeeSource"  IS DISTINCT FROM OLD."processingFeeSource"
    OR NEW."feeBearer"            IS DISTINCT FROM OLD."feeBearer"
    OR NEW."feeCategory"          IS DISTINCT FROM OLD."feeCategory"
    OR NEW."processingFeeAt"      IS DISTINCT FROM OLD."processingFeeAt"
  ) THEN
    RAISE EXCEPTION 'Les frais appliqués à une transaction ne peuvent plus être modifiés';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER transactions_fee_snapshot_frozen
  BEFORE UPDATE ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION transactions_fee_snapshot_frozen();

-- ── Grille initiale (indicative, à confirmer avec Genius Pay : verified = false) ──
INSERT INTO "transaction_fee_rates"
  ("id", "code", "label", "provider", "methodType", "percent", "fixedFee", "matchKeys", "isActive", "isDefault", "verified", "sortOrder", "updatedAt")
VALUES
  ('tfr_wave',          'wave',          'Wave',                             'Wave',     'mobile_money', 2.50, 100, ARRAY['wave','mobile_money:wave'],                                             true, false, false, 1, NOW()),
  ('tfr_paystack_momo', 'paystack_momo', 'MTN / Orange Money via Paystack',  'Paystack', 'mobile_money', 4.50, 100, ARRAY['paystack','mobile_money:paystack','mtn_money','mtn_momo','mtn','orange_money','orange'], true, false, false, 2, NOW()),
  ('tfr_pal_momo',      'pal_momo',      'Mobile Money via PAL',             'PAL',      'mobile_money', 4.50, 100, ARRAY['pal','mobile_money:pal'],                                               true, false, false, 3, NOW()),
  ('tfr_cinetpay_momo', 'cinetpay_momo', 'Mobile Money via CinetPay',        'CinetPay', 'mobile_money', 6.00, 100, ARRAY['cinetpay','mobile_money:cinetpay'],                                     true, false, false, 4, NOW()),
  ('tfr_card_paystack', 'card_paystack', 'Carte bancaire via Paystack',      'Paystack', 'card',         6.00, 100, ARRAY['card:paystack'],                                                        true, false, false, 5, NOW()),
  ('tfr_card_stripe',   'card_stripe',   'Carte bancaire via Stripe',        'Stripe',   'card',         6.00, 100, ARRAY['card:stripe','stripe'],                                                 true, false, false, 6, NOW())
ON CONFLICT ("code") DO NOTHING;

-- ── Qui supporte les frais (valeurs initiales, modifiables dans l'administration) ──
INSERT INTO "transaction_fee_categories" ("id", "code", "label", "scope", "bearer", "sortOrder", "updatedAt")
VALUES
  ('tfc_abonnement',             'abonnement',                'Abonnements',                     'primeo_service', 'primeo',       1,  NOW()),
  ('tfc_renouvellement',         'renouvellement',            'Renouvellements',                 'primeo_service', 'primeo',       2,  NOW()),
  ('tfc_boost',                  'boost',                     'Boosts',                          'primeo_service', 'primeo',       3,  NOW()),
  ('tfc_publication_supp',       'publication_supplementaire','Publications supplémentaires',    'primeo_service', 'primeo',       4,  NOW()),
  ('tfc_service_primeo',         'service_primeo',            'Autres services Primeo',          'primeo_service', 'primeo',       5,  NOW()),
  ('tfc_reservation_hotel',      'reservation_hotel',         'Réservations hôtelières',         'booking',        'professional', 6,  NOW()),
  ('tfc_reservation_logement',   'reservation_logement',      'Réservations de logements',       'booking',        'professional', 7,  NOW()),
  ('tfc_reservation_restaurant', 'reservation_restaurant',    'Réservations de restaurants',     'booking',        'professional', 8,  NOW()),
  ('tfc_reservation_immobilier', 'reservation_immobilier',    'Réservations immobilières',       'booking',        'professional', 9,  NOW()),
  ('tfc_reservation_autre',      'reservation_autre',         'Autres réservations',             'booking',        'professional', 10, NOW())
ON CONFLICT ("code") DO NOTHING;
