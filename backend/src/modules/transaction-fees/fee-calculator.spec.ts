// Tests du calcul des frais de transaction : formule, moyens de paiement, payeur par
// catégorie, priorité aux frais réels Genius Pay, cas limites.
import {
  computeFee, matchRate, resolveCategory, buildFeeSnapshot, extractGeniusPayFeeInfo, candidateKeys,
  type FeeRateLike, type FeeCategoryLike,
} from './fee-calculator';

// Grille initiale (identique à la migration 20261212150000_transaction_fees)
const RATES: FeeRateLike[] = [
  { code: 'wave', label: 'Wave', percent: 2.5, fixedFee: 100, matchKeys: ['wave', 'mobile_money:wave'], isActive: true },
  { code: 'paystack_momo', label: 'MTN / Orange Money via Paystack', percent: 4.5, fixedFee: 100, matchKeys: ['paystack', 'mobile_money:paystack', 'mtn_money', 'mtn_momo', 'mtn', 'orange_money', 'orange'], isActive: true },
  { code: 'pal_momo', label: 'Mobile Money via PAL', percent: 4.5, fixedFee: 100, matchKeys: ['pal', 'mobile_money:pal'], isActive: true },
  { code: 'cinetpay_momo', label: 'Mobile Money via CinetPay', percent: 6, fixedFee: 100, matchKeys: ['cinetpay', 'mobile_money:cinetpay'], isActive: true },
  { code: 'card_paystack', label: 'Carte bancaire via Paystack', percent: 6, fixedFee: 100, matchKeys: ['card:paystack'], isActive: true },
  { code: 'card_stripe', label: 'Carte bancaire via Stripe', percent: 6, fixedFee: 100, matchKeys: ['card:stripe', 'stripe'], isActive: true },
];
const CATEGORIES: FeeCategoryLike[] = [
  { code: 'abonnement', bearer: 'primeo' },
  { code: 'renouvellement', bearer: 'primeo' },
  { code: 'boost', bearer: 'primeo' },
  { code: 'publication_supplementaire', bearer: 'primeo' },
  { code: 'service_primeo', bearer: 'primeo' },
  { code: 'reservation_hotel', bearer: 'professional' },
  { code: 'reservation_logement', bearer: 'professional' },
  { code: 'reservation_restaurant', bearer: 'professional' },
  { code: 'reservation_immobilier', bearer: 'professional' },
  { code: 'reservation_autre', bearer: 'professional' },
];

describe('computeFee', () => {
  it('exemple de référence : 10 000 FCFA par Wave → 350 de frais, 9 650 net', () => {
    expect(computeFee(10_000, 2.5, 100)).toEqual({ fee: 350, net: 9_650 });
  });
  it.each([
    [10_000, 4.5, 100, 550, 9_450],
    [10_000, 6, 100, 700, 9_300],
    [25_000, 2.5, 100, 725, 24_275],
    [1_333, 2.5, 100, 133, 1_200], // 33,325 arrondi à 33
  ])('%i FCFA à %s %% + %i → frais %i, net %i', (amount, p, f, fee, net) => {
    expect(computeFee(amount, p, f)).toEqual({ fee, net });
  });
  it('montant nul ou invalide → aucun frais', () => {
    expect(computeFee(0, 2.5, 100)).toEqual({ fee: 0, net: 0 });
    expect(computeFee(Number.NaN, 2.5, 100)).toEqual({ fee: 0, net: 0 });
  });
  it('les frais ne dépassent jamais le montant', () => {
    expect(computeFee(80, 2.5, 100)).toEqual({ fee: 80, net: 0 });
  });
});

describe('matchRate — moyen de paiement réellement utilisé', () => {
  it.each([
    [{ paymentMethod: 'mobile_money', provider: 'wave' }, 'wave'],
    [{ paymentMethod: 'mobile_money', provider: 'mtn' }, 'paystack_momo'],
    [{ paymentMethod: 'mobile_money', provider: 'Orange Money' }, 'paystack_momo'],
    [{ paymentMethod: 'mobile_money', provider: 'cinetpay' }, 'cinetpay_momo'],
    [{ paymentMethod: 'card', provider: 'paystack' }, 'card_paystack'],
    [{ paymentMethod: 'card', provider: 'stripe' }, 'card_stripe'],
    [{ paymentMethod: 'wave' }, 'wave'],
  ])('%j → %s', (info, code) => {
    expect(matchRate(RATES, info)?.code).toBe(code);
  });
  it('« card + paystack » ne tombe pas sur le tarif mobile money Paystack', () => {
    expect(candidateKeys({ paymentMethod: 'card', provider: 'paystack' })[0]).toBe('card:paystack');
  });
  it('tarif désactivé ignoré ; moyen inconnu → tarif par défaut s’il existe, sinon aucun', () => {
    const rates = RATES.map((r) => (r.code === 'wave' ? { ...r, isActive: false } : r));
    expect(matchRate(rates, { provider: 'wave' })).toBeNull();
    expect(matchRate(RATES, { provider: 'inconnu' })).toBeNull();
    const withDefault = RATES.map((r) => (r.code === 'paystack_momo' ? { ...r, isDefault: true } : r));
    expect(matchRate(withDefault, { provider: 'inconnu' })?.code).toBe('paystack_momo');
  });
});

describe('resolveCategory', () => {
  it.each([
    [{ type: 'subscription_payment', notes: 'upgrade:business:full — Abonnement Business' }, 'abonnement'],
    [{ type: 'subscription_payment', notes: 'renewal:business' }, 'renouvellement'],
    [{ type: 'subscription_payment', notes: 'extra_slots:3' }, 'publication_supplementaire'],
    [{ type: 'boost_purchase', notes: 'prop-1' }, 'boost'],
    [{ type: 'market_report_purchase' }, 'service_primeo'],
    [{ type: 'client_payment', propertyType: 'hotel' }, 'reservation_hotel'],
    [{ type: 'client_payment', propertyType: 'residence' }, 'reservation_logement'],
    [{ type: 'client_payment', propertyType: 'restaurant' }, 'reservation_restaurant'],
    [{ type: 'client_payment', propertyType: 'immobilier_location' }, 'reservation_immobilier'],
    [{ type: 'client_payment', propertyType: null }, 'reservation_autre'],
  ])('%j → %s', (input, cat) => {
    expect(resolveCategory(input)).toBe(cat);
  });
});

// Scénarios demandés : la responsabilité, le montant et le net sont vérifiés pour chacun.
describe('buildFeeSnapshot — scénarios', () => {
  const snap = (category: string, amount: number, info?: Parameters<typeof buildFeeSnapshot>[0]['info']) =>
    buildFeeSnapshot({ amount, category, categories: CATEGORIES, rates: RATES, info });

  it('1. abonnement payé par Wave → frais à la charge de Primeo', () => {
    const s = snap('abonnement', 10_000, { paymentMethod: 'mobile_money', provider: 'wave' });
    expect(s).toMatchObject({ feeBearer: 'primeo', processingMethod: 'wave', processingFee: 350, processingNet: 9_650, processingFeeSource: 'grille' });
  });
  it('2. boost payé par MTN → Primeo', () => {
    const s = snap('boost', 2_000, { paymentMethod: 'mobile_money', provider: 'mtn' });
    expect(s).toMatchObject({ feeBearer: 'primeo', processingMethod: 'paystack_momo', processingFee: 190, processingNet: 1_810 });
  });
  it('3. publication supplémentaire payée par carte Stripe → Primeo', () => {
    const s = snap('publication_supplementaire', 1_500, { paymentMethod: 'card', provider: 'stripe' });
    expect(s).toMatchObject({ feeBearer: 'primeo', processingMethod: 'card_stripe', processingFee: 190, processingNet: 1_310 });
  });
  it('4. réservation d’hôtel payée par Wave → professionnel, net 9 650', () => {
    const s = snap('reservation_hotel', 10_000, { paymentMethod: 'mobile_money', provider: 'wave' });
    expect(s).toMatchObject({ feeBearer: 'professional', processingFee: 350, processingNet: 9_650 });
  });
  it('5. réservation de restaurant payée par Orange Money → professionnel', () => {
    const s = snap('reservation_restaurant', 20_000, { paymentMethod: 'mobile_money', provider: 'orange_money' });
    expect(s).toMatchObject({ feeBearer: 'professional', processingMethod: 'paystack_momo', processingFee: 1_000, processingNet: 19_000 });
  });
  it('6. réservation immobilière payée par carte Paystack → professionnel', () => {
    const s = snap('reservation_immobilier', 150_000, { paymentMethod: 'card', provider: 'paystack' });
    expect(s).toMatchObject({ feeBearer: 'professional', processingMethod: 'card_paystack', processingFee: 9_100, processingNet: 140_900 });
  });
  it('7. plusieurs moyens : les frais réels renvoyés par Genius Pay priment sur la grille', () => {
    const s = snap('reservation_logement', 10_000, { paymentMethod: 'mobile_money', provider: 'wave', fees: 300, netAmount: 9_700 });
    expect(s).toMatchObject({ processingFeeSource: 'geniuspay', processingFee: 300, processingNet: 9_700, processingMethod: 'wave' });
  });
  it('frais réels incohérents (supérieurs au montant) → grille', () => {
    expect(snap('reservation_hotel', 1_000, { provider: 'wave', fees: 5_000 }).processingFeeSource).toBe('grille');
  });
  it('moyen non reconnu et sans frais réels → 0 et « inconnu » (aucun prélèvement injustifié)', () => {
    expect(snap('reservation_hotel', 10_000, { provider: 'autre' })).toMatchObject({ processingFee: 0, processingNet: 10_000, processingFeeSource: 'inconnu' });
  });
  it('payeur modifiable : réservation hôtel basculée sur Primeo', () => {
    const cats = CATEGORIES.map((c) => (c.code === 'reservation_hotel' ? { ...c, bearer: 'primeo' as const } : c));
    expect(buildFeeSnapshot({ amount: 10_000, category: 'reservation_hotel', categories: cats, rates: RATES, info: { provider: 'wave' } }).feeBearer).toBe('primeo');
  });
  it('catégorie absente de la configuration → réservation = professionnel, service = Primeo', () => {
    expect(buildFeeSnapshot({ amount: 1, category: 'reservation_x', categories: [], rates: RATES }).feeBearer).toBe('professional');
    expect(buildFeeSnapshot({ amount: 1, category: 'abonnement', categories: [], rates: RATES }).feeBearer).toBe('primeo');
  });
});

describe('extractGeniusPayFeeInfo', () => {
  it('lit le format du webhook payment.success', () => {
    expect(extractGeniusPayFeeInfo({
      reference: 'MTX-1', amount: 10000, fees: 350, net_amount: 9650, payment_method: 'mobile_money', provider: 'wave',
    })).toEqual({ fees: 350, netAmount: 9650, paymentMethod: 'mobile_money', provider: 'wave', gateway: null });
  });
  it('accepte les nombres en chaîne et l’objet imbriqué « payment »', () => {
    expect(extractGeniusPayFeeInfo({ payment: { fees: '350.00', gateway: 'wave' } })).toMatchObject({ fees: 350, gateway: 'wave' });
  });
  it('rien d’exploitable → undefined', () => {
    expect(extractGeniusPayFeeInfo({ reference: 'x', amount: 1 })).toBeUndefined();
    expect(extractGeniusPayFeeInfo(undefined)).toBeUndefined();
  });
});
